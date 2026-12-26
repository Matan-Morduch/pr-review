import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { ACTIONS, decide, type Level, type Levels, levelsOfToday, newLevels } from './autopilot'
import { askLevels, levelOf } from './autopilotLevels'

// Files as they were saved before there was one choice for all projects. What they let Autopilot do must not change.
const dataDir = mkdtempSync(path.join(tmpdir(), 'autopilot-old-'))
const file = (name: string) => path.join(dataDir, name)
const write = (name: string, value: unknown) => writeFileSync(file(name), JSON.stringify(value))
const saved = () => JSON.parse(readFileSync(file('autopilot.json'), 'utf8')) as { projects: Record<string, unknown>; standalone: unknown; onForNew?: boolean }
let server: typeof import('../../server/autopilot.ts')
let run: typeof import('../../server/autopilotRun.ts')
let automation: typeof import('../../server/automation.ts')

const AT = '2026-12-01T08:00:00.000Z'
const STANDALONE_ROWS: Levels = { ...newLevels(), fix: 'self', ticket: 'self', handover: 'self', move: 'self' }
const OLD = {
  paused: null,
  limits: { runsPerDay: 600, budgetPerDay: 4000 },
  workHours: { days: [0, 1, 2, 3, 4, 5, 6], from: '09:00', to: '18:00', zone: 'Asia/Jerusalem' },
  onForNew: true,
  standalone: { on: false, levels: STANDALONE_ROWS, since: AT },
  usual: { project: { fix: 'never', investigate: 'never' } },
  projects: {
    // From the day the table came: everything by itself, and the whole-feature check never chosen.
    'ANCR-1': { levels: levelsOfToday(true), since: AT },
    // The start table.
    'ANCR-2': { levels: newLevels(), since: null },
    // Answers from the start, a row that went back to Ask me, and a follow-up set to Never.
    'ANCR-3': { levels: { ...newLevels(), fix: 'ask', handover: 'never', 'ticket-fix': 'never', 'next-slices': 'self' }, since: null, chosen: ['handover', 'ticket-fix'], dropped: { fix: { at: AT, why: 'The check of #1 on demo failed' } } },
    // Saved before some rows existed, with one level the row does not have.
    'ANCR-4': { levels: { fix: 'self', scan: 'ask' }, since: null },
    // Switched off, with its own rows.
    'ANCR-5': { levels: { ...newLevels(), move: 'self' }, since: null },
  },
}
const EXPECTED: Record<string, { on: boolean; levels: Levels; level: string }> = {
  'ANCR-1': { on: true, levels: { ...levelsOfToday(true), 'feature-check': 'ask' }, level: 'custom' },
  'ANCR-2': { on: true, levels: newLevels(), level: 'recommended' },
  'ANCR-3': { on: true, levels: { ...newLevels(), handover: 'never', 'ticket-fix': 'never', 'next-slices': 'self' }, level: 'custom' },
  'ANCR-4': { on: true, levels: { ...newLevels(), fix: 'self' }, level: 'custom' },
  'ANCR-5': { on: false, levels: { ...newLevels(), move: 'self' }, level: 'off' },
}
const TICKETS = Object.keys(EXPECTED)

const put = (body: Record<string, unknown>) => run.autopilotRoute('PUT', new URL('http://x/autopilot'), async () => body)

beforeAll(async () => {
  vi.stubEnv('PR_REVIEW_DATA_DIR', dataDir)
  vi.stubGlobal('fetch', () => Promise.reject(new Error('no network in tests')))
  server = await import('../../server/autopilot.ts')
  run = await import('../../server/autopilotRun.ts')
  automation = await import('../../server/automation.ts')
})
beforeEach(() => {
  write('autopilot.json', OLD)
  write('projects.json', { projects: TICKETS.map((ticket) => ({ ticket, addedAt: AT })) })
  write('automation.json', { projects: Object.fromEntries(TICKETS.map((ticket) => [ticket, { settings: { auto: EXPECTED[ticket].on, fullstack: null, slackChannel: null } }])), rollouts: [], log: [] })
})

const expectSameBehaviour = async () => {
  for (const [ticket, { on, levels }] of Object.entries(EXPECTED)) {
    expect(await automation.projectSwitch(ticket)).toBe(on)
    expect([ticket, server.policyOfProject(await server.readAutopilot(), ticket).levels]).toEqual([ticket, levels])
    for (const { id } of ACTIONS) expect([ticket, id, await server.mayStart(ticket, on, id)]).toEqual([ticket, id, decide(id, { policy: { on, levels }, paused: false })])
  }
  const { standalone } = await server.readAutopilot()
  expect(standalone).toMatchObject({ on: false, levels: STANDALONE_ROWS, since: AT })
}

describe('an Autopilot file from before the levels', () => {
  it('lets every project do exactly what it did, and names a table that fits no level Custom', async () => {
    await expectSameBehaviour()
    const store = await server.readAutopilot()
    for (const [ticket, { on, level }] of Object.entries(EXPECTED)) expect([ticket, levelOf({ on, levels: server.policyOfProject(store, ticket).levels })]).toEqual([ticket, level])
  })

  it('shows every project as its own choice, and reading it writes nothing', async () => {
    const before = readFileSync(file('autopilot.json'), 'utf8')
    const status = await run.autopilotStatus(null)
    expect(status).toMatchObject({ all: { on: true, header: 'Recommended' }, following: 0, standalone: { on: false, follows: false, header: 'Off' } })
    expect(status.own?.map((one) => one.project)).toEqual(TICKETS)
    expect(readFileSync(file('autopilot.json'), 'utf8')).toBe(before)
  })

  it('a new choice for all projects changes none of the old tables', async () => {
    await put({ all: { on: false } })
    await expectSameBehaviour()
    await put({ all: { on: true, levels: { fix: 'self', investigate: 'never' } } })
    await expectSameBehaviour()
    expect(saved().projects).toEqual(OLD.projects)
    expect(saved().standalone).toMatchObject(OLD.standalone)
  })

  it('gives a new project the table it got before, with the switch it had', async () => {
    expect(await server.giveTable('ANCR-9')).toEqual({ added: true, on: true })
    expect((await server.readAutopilot()).projects['ANCR-9'].levels).toEqual(newLevels())
    write('autopilot.json', { ...OLD, onForNew: false })
    expect(await server.giveTable('ANCR-9')).toEqual({ added: true, on: false })
    expect((await run.autopilotStatus(null)).all.header).toBe('Off')
    // The switch is part of the choice now, so an old value cannot come back.
    await put({ all: { on: true } })
    expect(saved().onForNew).toBeUndefined()
    expect((await server.readAutopilot()).all.on).toBe(true)
  })

  it('an alert keeps the table of work without a project', async () => {
    await server.giveTable('ANCR-10', true)
    expect((await server.readAutopilot()).projects['ANCR-10'].levels).toEqual(STANDALONE_ROWS)
    expect(await server.mayRunCommands(null)).toBe(true)
    write('autopilot.json', { ...OLD, standalone: { ...OLD.standalone, levels: { ...STANDALONE_ROWS, 'run-command': 'never' } } })
    expect(await server.mayRunCommands(null)).toBe(false)
  })
})

describe('the choice for all projects', () => {
  it('moves only the projects that follow it, and Custom comes back as it was', async () => {
    await put({ project: 'ANCR-5', follows: true })
    expect(await automation.projectSwitch('ANCR-5')).toBe(true)
    await put({ all: { on: true, levels: askLevels() } })
    const store = await server.readAutopilot()
    expect(store.projects['ANCR-5']).toMatchObject({ follows: true, levels: askLevels(), kept: EXPECTED['ANCR-5'].levels })
    expect(server.policyOfProject(store, 'ANCR-1').levels).toEqual(EXPECTED['ANCR-1'].levels)
    await put({ all: { on: false } })
    expect(await automation.projectSwitch('ANCR-5')).toBe(false)
    expect((await run.autopilotStatus(null)).following).toBe(1)
  })

  it('a project changed anywhere else stops following', async () => {
    await put({ project: 'ANCR-2', follows: true })
    await server.setAlways('ANCR-2', 'fix')
    await put({ all: { on: false } })
    expect(await automation.projectSwitch('ANCR-2')).toBe(true)
    expect(server.policyOfProject(await server.readAutopilot(), 'ANCR-2').levels.fix).toBe('self')
  })

  it('takes every project at once when you ask for it, but not the work without a project', async () => {
    await put({ followAll: true })
    const status = await run.autopilotStatus(null)
    expect(status).toMatchObject({ following: TICKETS.length, own: [], standalone: { on: false, follows: false } })
    expect((await server.readAutopilot()).projects['ANCR-3'].kept).toEqual(EXPECTED['ANCR-3'].levels)
  })
})

describe('a data folder without an Autopilot file', () => {
  it('a new copy starts on Ask me first, everywhere', async () => {
    for (const name of ['autopilot.json', 'projects.json', 'automation.json']) rmSync(file(name))
    const store = await server.readAutopilot()
    expect(levelOf(store.all)).toBe('ask')
    expect(levelOf(store.standalone)).toBe('ask')
    await server.giveTable('ANCR-1')
    expect(Object.values(server.policyOfProject(await server.readAutopilot(), 'ANCR-1').levels).filter((level: Level) => level === 'self')).toHaveLength(3)
  })
  it('one with projects from before the table keeps what they did', async () => {
    rmSync(file('autopilot.json'))
    const store = await server.readAutopilot()
    expect(levelOf(store.all)).toBe('recommended')
    expect(store.projects['ANCR-1'].levels).toEqual(levelsOfToday(true))
    expect(store.projects['ANCR-5'].levels).toEqual(newLevels())
    expect(store.standalone.on).toBe(false)
  })
})
