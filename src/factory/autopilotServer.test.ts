import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { sandboxEnv, sandboxFetch } from '../../server/sandbox/prepare.ts'
import type { World } from '../../server/sandbox/world.ts'
import type { Job } from '../hub/jobs'
import type { AppEvent } from './events'
import type { Proposal, ProposalCard } from './proposals'
import type { SendRow } from './sendQueue'

// The seeded sandbox with the real server modules: ssh, Claude, GitHub and Linear are fakes.
const root = path.join(mkdtempSync(path.join(tmpdir(), 'autopilot-')), 'box')
const PROJECT = 'ANCR-5737'
const data = <T>(name: string): T => JSON.parse(readFileSync(path.join(root, 'data', name), 'utf8')) as T
const write = (name: string, value: unknown) => writeFileSync(path.join(root, 'data', name), JSON.stringify(value))
const jobs = () => data<{ jobs: Job[] }>('jobs.json').jobs
const world = () => JSON.parse(readFileSync(path.join(root, 'world.json'), 'utf8')) as World
const stateOf = (ticket: string) => world().tickets.find((candidate) => candidate.id === ticket)?.state
const events = () => readFileSync(path.join(root, 'data', 'events.jsonl'), 'utf8').trim().split('\n').map((line) => JSON.parse(line) as AppEvent)
const outward = () => readFileSync(path.join(root, 'outward.jsonl'), 'utf8')

let run: typeof import('../../server/autopilotRun.ts')
let automation: typeof import('../../server/automation.ts')
let log: typeof import('../../server/events.ts')
let atRest: () => Promise<void>

const call = async <T>(method: string, address: string, body: Record<string, unknown> = {}): Promise<T> => (await run.autopilotRoute(method, new URL(address, 'http://x'), async () => body)) as T
const cards = async () => (await call<{ cards: ProposalCard[] }>('GET', `/proposals?project=${PROJECT}`)).cards
const cardLike = (fits: (card: ProposalCard) => boolean): Promise<ProposalCard> =>
  vi.waitFor(
    async () => {
      await run.passNow(PROJECT)
      const found = (await cards()).find(fits)
      if (!found) throw new Error('Autopilot does not ask for it')
      return found
    },
    { timeout: 10_000, interval: 50 },
  )
const queue = async () => (await call<{ items: SendRow[] }>('GET', '/send-queue')).items
let seeded = new Set<string>()
let clicks = 0
const answer = (ids: string[], act = 'accept', key = `click-number-${(clicks += 1)}`) => call<{ text: string }>('POST', '/proposals/act', { ids, act, key })
const settled = async (kind: string, count = 1) => {
  await vi.waitFor(() => expect(jobs().filter((job) => job.kind === kind && job.state === 'done' && !seeded.has(job.id))).toHaveLength(count), { timeout: 15_000, interval: 50 })
  await atRest()
  await run.passNow(PROJECT)
}
const setLevels = (levels: Record<string, string>) => {
  const store = data<{ projects: Record<string, unknown> }>('autopilot.json')
  write('autopilot.json', { ...store, projects: { ...store.projects, [PROJECT]: { levels, since: null } } })
}

beforeAll(async () => {
  execFileSync(process.execPath, ['sandbox/seed.mjs', root], { stdio: 'ignore' })
  seeded = new Set(jobs().map((job) => job.id))
  vi.stubEnv('PR_REVIEW_DATA_DIR', path.join(root, 'data'))
  vi.stubEnv('PR_REVIEW_SANDBOX', root)
  for (const [name, value] of Object.entries(sandboxEnv({ LANG: 'C' }, root, path.resolve('sandbox/bin'), path.dirname(process.execPath)))) vi.stubEnv(name, value)
  vi.stubGlobal('fetch', sandboxFetch(root))
  run = await import('../../server/autopilotRun.ts')
  atRest = (await import('../../server/jobs.ts')).jobsAtRest
  automation = await import('../../server/automation.ts')
  log = await import('../../server/events.ts')
}, 60_000)

describe('Autopilot on the server', { timeout: 30_000 }, () => {
  it('starts nothing while paused, and still says what it would do', async () => {
    const status = await call<{ paused: string | null; project: { header: string } }>('POST', '/autopilot/pause', { paused: true })
    expect(status.paused).toMatch(/^20/)
    await run.passNow(PROJECT)
    expect(jobs().filter((job) => job.kind === 'investigate')).toHaveLength(0)
    await call('POST', '/autopilot/pause', { paused: false })
    expect(await call('POST', '/autopilot/preview', { project: PROJECT })).toEqual({ text: 'starts 1 investigation now' })
  })

  it('investigates a new bug by itself, then asks before the fix', async () => {
    await run.passNow(PROJECT)
    const { pump } = await import('../../server/jobs.ts')
    await pump(PROJECT)
    await settled('investigate')
    expect((await cards()).map((card) => card.title)).toEqual(['Create 3 tickets', 'Open a draft fix PR for ANCR-9112'])
    expect(jobs().filter((job) => job.kind === 'fix')).toHaveLength(0)
    expect((await call<{ today: { runs: number } }>('GET', '/autopilot')).today.runs).toBe(1)
  })

  it('runs an accepted proposal once, whatever is clicked twice', async () => {
    const card = await cardLike((candidate) => candidate.action === 'fix')
    const ids = card.options[0].ids
    const [first, second] = await Promise.all([answer(ids, 'accept', 'same-click-1'), answer(ids, 'accept', 'same-click-1')])
    expect(second.text).toBe(first.text)
    expect((await answer(ids)).text).toBe('It was answered already')
    await settled('fix')
    expect(jobs().filter((job) => job.kind === 'fix')).toHaveLength(1)
    expect(jobs().find((job) => job.kind === 'fix')?.by).toBe('you')
    expect((await cards()).map((candidate) => candidate.action)).toEqual(['ticket'])
  })

  it('makes a batch of tickets with one click', async () => {
    const [card] = await cards()
    await answer(card.options[0].ids)
    await settled('ticket', 3)
    expect(world().tickets.filter((ticket) => ticket.parent === PROJECT && ticket.id > 'ANCR-9400').length).toBe(3)
  })

  it('moves a fixed ticket only after a yes, comments on it, and can undo the move', async () => {
    const merged = world()
    for (const pr of merged.prs) if (pr.number === 14790) Object.assign(pr, { state: 'MERGED', mergedAt: new Date().toISOString() })
    writeFileSync(path.join(root, 'world.json'), JSON.stringify(merged))
    const server = await import('../../server/jobs.ts')
    // As Autopilot starts it: a check you click yourself needs no second yes.
    await server.addJob(PROJECT, { kind: 'verify', subject: '#14790', input: { bugs: 'ANCR-9112', pr: '14790' } }, 'app')
    await server.pump(PROJECT)
    await settled('verify')
    const before = stateOf('ANCR-9112')
    const card = await cardLike((candidate) => candidate.action === 'move')
    expect(card.title).toBe('Move ANCR-9112 to Ready for QA')
    await answer(card.options[0].ids)
    expect(stateOf('ANCR-9112')).toBe('Ready for QA')
    expect(world().tickets.find((ticket) => ticket.id === 'ANCR-9112')?.comments?.at(-1)?.body).toContain('Checked on demo: the bug is gone.')
    await vi.waitFor(() => expect(events().some((event) => event.type === 'ticket.moved')).toBe(true))
    const moved = events().findLast((event) => event.type === 'ticket.moved')!
    expect(moved).toMatchObject({ by: 'you', where: 'linear', data: { from: before, to: 'Ready for QA', why: expect.stringMatching(/^checked on demo/) } })
    await log.events.undo(moved.id)
    expect(stateOf('ANCR-9112')).toBe(before)
  })

  it('waits with a message, lets you cancel it, and sends it only when its time came', async () => {
    const state = data<{ jobs: Job[] }>('jobs.json')
    const found = (bug: string): Job => ({ id: `found-${bug}`, ticket: PROJECT, kind: 'investigate', subject: bug, input: { bug }, state: 'done', by: 'app', createdAt: new Date().toISOString(), startedAt: null, finishedAt: new Date().toISOString(), result: { area: 'frontend', sure: true, summary: 'The button is hidden' }, answer: '', seen: true })
    await atRest()
    write('jobs.json', { ...state, jobs: [...state.jobs, found('ANCR-9301'), found('ANCR-9302')] })
    setLevels({ handover: 'self', investigate: 'never', fix: 'never' })
    await run.passNow(PROJECT)
    const waiting = await queue()
    expect(waiting.map((item) => item.title)).toEqual(['Hand ANCR-9301 over to Dana Frontend', 'Hand ANCR-9302 over to Dana Frontend'])
    expect(Date.parse(waiting[0].sendAt) - Date.parse(waiting[0].queuedAt)).toBeGreaterThanOrEqual(10 * 60_000)
    await call('POST', '/send-queue/cancel', { id: waiting[0].id })
    const { runTimerOnce } = await import('../../server/timers.ts')
    await runTimerOnce('send-queue')
    expect(jobs().filter((job) => job.kind === 'handover')).toHaveLength(0)
    const stored = data<{ items: SendRow[] }>('send-queue.json')
    write('send-queue.json', { items: stored.items.map((item) => ({ ...item, queuedAt: '2026-12-01T08:00:00.000Z' })) })
    write('autopilot.json', { ...data<object>('autopilot.json'), workHours: { days: [0, 1, 2, 3, 4, 5, 6], from: '00:00', to: '23:59', zone: 'Asia/Jerusalem' } })
    await runTimerOnce('send-queue')
    await settled('handover')
    expect(jobs().filter((job) => job.kind === 'handover').map((job) => job.subject)).toEqual(['ANCR-9302'])
    await run.passNow(PROJECT)
    expect(await queue()).toEqual([])
  })

  it('drops the fix row to Ask me after a failed check, with both ways out on one card', async () => {
    setLevels({ fix: 'self', investigate: 'never', ticket: 'never', handover: 'never' })
    const answers = JSON.parse(readFileSync(path.join(root, 'answers.json'), 'utf8')) as { match: string; text: unknown }[]
    writeFileSync(path.join(root, 'answers.json'), JSON.stringify([{ match: 'pull request #14795', text: { fixed: false, rolledOut: true, detail: 'It still shows 1.24' } }, ...answers]))
    await (await import('../../server/jobs.ts')).requestJob(PROJECT, { kind: 'verify', subject: '#14795', input: { bugs: 'ANCR-9078', pr: '14795' } })
    await settled('verify', 2)
    const status = () => call<{ project: { levels: Record<string, string>; dropped: Record<string, { why: string }> } }>('GET', `/autopilot?project=${PROJECT}`)
    await vi.waitFor(async () => expect((await status()).project).toMatchObject({ levels: { fix: 'ask' }, dropped: { fix: { why: 'The check of #14795 on demo failed' } } }), 5000)
    const card = await cardLike((candidate) => candidate.id.startsWith('check-failed'))
    expect(card.options.map((option) => option.label)).toEqual(['Fix again, try 2 of 3', 'Revert #14795'])
    await answer(card.options[1].ids)
    await settled('revert')
    expect((await cards()).some((candidate) => candidate.id.startsWith('check-failed'))).toBe(false)
  })

  it('only asks to check a finished feature until you chose By itself, then checks it once while its switch is on and you did not close it', async () => {
    const FEATURE = 'ANCR-6668'
    const next = world()
    for (const pr of next.prs) if (pr.number === 13839) Object.assign(pr, { state: 'MERGED', mergedAt: new Date().toISOString(), updatedAt: new Date().toISOString() })
    writeFileSync(path.join(root, 'world.json'), JSON.stringify(next))
    await (await import('../../server/hub.ts')).loadHub(true)
    const checks = () => jobs().filter((job) => job.ticket === FEATURE && job.kind === 'devtest')
    await run.passNow(FEATURE)
    expect(checks()).toEqual([])
    await automation.setSwitch(FEATURE, true)
    write('items.json', { archived: { [`feature:${FEATURE}`]: new Date().toISOString() } })
    await run.passNow(FEATURE)
    expect(checks()).toEqual([])
    write('items.json', { archived: {} })
    await run.passNow(FEATURE)
    expect(checks()).toEqual([])
    expect((await call<{ cards: ProposalCard[] }>('GET', `/proposals?project=${FEATURE}`)).cards.map((card) => card.action)).toContain('feature-check')
    expect((await call<{ project: { unanswered: string[] } }>('GET', `/autopilot?project=${FEATURE}`)).project.unanswered).toEqual(['feature-check'])
    await call('POST', '/autopilot/setup', { ticket: FEATURE, answers: { 'feature-check': 'self' } })
    expect((await call<{ project: { unanswered: string[]; levels: Record<string, string> } }>('GET', `/autopilot?project=${FEATURE}`)).project).toMatchObject({ unanswered: [], levels: { 'feature-check': 'self' } })
    expect(checks()).toEqual([])
    write('items.json', { archived: {}, featureChecks: { [`feature:${FEATURE}`]: { on: false, at: new Date().toISOString(), why: 'backend refactor' } } })
    await run.passNow(FEATURE)
    await run.passNow(FEATURE)
    expect(checks()).toEqual([])
    write('items.json', { archived: {} })
    await run.passNow(FEATURE)
    await run.passNow(FEATURE)
    expect(checks()).toMatchObject([{ subject: FEATURE, input: {}, by: 'app', action: 'feature-check' }])
    expect(events().filter((event) => event.text === 'Autopilot started: Check the whole feature on demo').map((event) => event.ticket)).toEqual([FEATURE])
    await automation.setSwitch(FEATURE, false)
  })

  it('keeps answers at the start for a project or bug without a table until it gets one', async () => {
    await call('POST', '/autopilot/setup', { ticket: 'ANCR-77001', kind: 'project', answers: { 'feature-check': 'never', fix: 'self', move: 'self' }, remember: true })
    await call('POST', '/autopilot/setup', { work: 'w-setup01', kind: 'bug', answers: { fix: 'self', 'check-demo': 'never' } })
    const { giveTable, readAutopilot } = await import('../../server/autopilot.ts')
    await giveTable('ANCR-77001')
    await giveTable('ANCR-77002', true, 'w-setup01')
    const store = await readAutopilot()
    expect(store.projects['ANCR-77001']).toMatchObject({ levels: { 'feature-check': 'never', fix: 'self', move: 'ask' }, chosen: ['feature-check', 'fix'] })
    expect(store.projects['ANCR-77002']).toMatchObject({ levels: { fix: 'self', 'check-demo': 'never' }, chosen: ['fix', 'check-demo'] })
    expect(store.setups).toEqual({})
    expect((await call<{ usual: unknown }>('GET', '/autopilot')).usual).toEqual({ project: { 'feature-check': 'never', fix: 'self' } })
    await expect(call('POST', '/autopilot/setup', { ticket: '-rf', answers: {} })).rejects.toThrow('Which project or bug')
  })

  it('counts a row changed in the table as chosen, and only that row', async () => {
    const FEATURE = 'ANCR-6668'
    await call('PUT', '/autopilot', { project: PROJECT, levels: { handover: 'never' } })
    const { readAutopilot } = await import('../../server/autopilot.ts')
    expect((await readAutopilot()).projects[PROJECT].chosen).toContain('handover')
    expect((await call<{ project: { unanswered: string[] } }>('GET', `/autopilot?project=${PROJECT}`)).project.unanswered).toEqual(['feature-check'])
    expect((await call<{ project: { unanswered: string[] } }>('GET', `/autopilot?project=${FEATURE}`)).project.unanswered).toEqual([])
  })

  it('has no daily limit when none is stored, keeps a stored one, and can go back to none', async () => {
    expect(await call('GET', '/autopilot')).toMatchObject({ limits: { runsPerDay: null, budgetPerDay: null }, limit: null })
    write('autopilot.json', { ...data<object>('autopilot.json'), limits: { runsPerDay: 60, budgetPerDay: 40 } })
    expect(await call('GET', '/autopilot')).toMatchObject({ limits: { runsPerDay: 60, budgetPerDay: 40 } })
    await call('PUT', '/autopilot', { limits: { runsPerDay: null, budgetPerDay: null } })
    expect(data<{ limits: unknown }>('autopilot.json').limits).toEqual({ runsPerDay: null, budgetPerDay: null })
    expect(await call('GET', '/autopilot')).toMatchObject({ limits: { runsPerDay: null, budgetPerDay: null }, limit: null })
  })

  it('pauses for the day at the cap and says so once', async () => {
    await call('PUT', '/autopilot', { limits: { runsPerDay: 0 } })
    expect(await call('GET', '/autopilot')).toMatchObject({ limit: { reached: 'cap' } })
    await call('GET', '/autopilot')
    expect(events().filter((event) => event.type === 'autopilot.limit')).toHaveLength(1)
    await expect(call('PUT', '/autopilot', { limits: { runsPerDay: -1 } })).rejects.toThrow('from 0 to 1000')
    await expect(call('PUT', '/autopilot', { workHours: { days: [], from: '09:00', to: '18:00' } })).rejects.toThrow('at least one day')
  })

  it('counts a bug that came back against the fix', async () => {
    setLevels({})
    const change = (state: string) => {
      const next = world()
      for (const ticket of next.tickets) if (ticket.id === 'ANCR-9112') ticket.state = state
      writeFileSync(path.join(root, 'world.json'), JSON.stringify(next))
      return automation.pollProject(PROJECT)
    }
    await change('Done')
    const { events: list } = await import('../../server/events.ts')
    expect((await list.all()).some((event) => event.data?.why === 'reopened')).toBe(false)
    const undone = (await list.all()).filter((event) => event.type === 'undone')
    for (const event of undone) event.at = '2026-12-01T08:00:00.000Z'
    await change('Todo')
    await vi.waitFor(async () => expect((await list.all()).filter((event) => event.data?.why === 'reopened').map((event) => event.data?.action)).toEqual(['fix', 'move']))
  })

  it('asks before it starts the next slices of a build, and starts them on your yes', async () => {
    setLevels({ fix: 'ask' })
    const status = await call<{ project: { levels: Record<string, string> } }>('GET', `/autopilot?project=${PROJECT}`)
    expect(status.project.levels['next-slices']).toBe('ask')
    const id = 'w-bbbb00005737'
    const seededItem = JSON.parse(readFileSync(path.join(root, 'data', 'work', 'w-aaaa00005737.json'), 'utf8')) as Record<string, unknown>
    const slices = [{ id: 'S1', title: 'Base', lane: 'backend', dependsOn: [], tasks: 1, summary: '' }, { id: 'S2', title: 'Next', lane: 'backend', dependsOn: ['S1'], tasks: 1, summary: '' }]
    write(`work/${id}.json`, { ...seededItem, id, guided: true, slices, launch: { mode: 'herdr', parallel: 2, started: ['S1'], at: '2026-12-16T10:00:00.000Z' }, buildMarks: { S1: { state: 'done', pr: 412, note: '' } }, sessions: [] })
    const asked = await cardLike((card) => card.action === 'next-slices')
    expect(asked).toMatchObject({ title: 'S1 opened its draft PR — start S2?', options: [{ label: 'Start' }] })
    expect(data<{ launch: { started: string[] } }>(`work/${id}.json`).launch.started).toEqual(['S1'])
    await answer(asked.options[0].ids)
    await vi.waitFor(() => expect(data<{ launch: { started: string[] } }>(`work/${id}.json`).launch.started).toContain('S2'), { timeout: 15_000, interval: 50 })
    await atRest()
  })

  it('always does it from one click: yes now, by itself from then on, and Undo asks again', async () => {
    const since = '2026-12-02T00:00:00.000Z'
    const known = new Set(jobs().map((job) => job.id))
    const fresh = (kind: string) => jobs().filter((job) => job.kind === kind && !known.has(job.id))
    const found = (bug: string): Job => ({ id: `always-${bug}`, ticket: PROJECT, kind: 'investigate', subject: bug, input: { bug }, state: 'done', by: 'app', createdAt: new Date().toISOString(), startedAt: null, finishedAt: new Date().toISOString(), result: { area: 'frontend', sure: true, summary: 'The button is hidden' }, answer: '', seen: true })
    const add = (bug: string) => write('jobs.json', { ...data<object>('jobs.json'), jobs: [...jobs(), found(bug)] })
    const table = async () => (await (await import('../../server/autopilot.ts')).readAutopilot()).projects[PROJECT]
    await call('PUT', '/autopilot', { limits: { runsPerDay: null, budgetPerDay: null } })
    write('autopilot.json', { ...data<{ projects: object }>('autopilot.json'), projects: { ...data<{ projects: object }>('autopilot.json').projects, [PROJECT]: { levels: { handover: 'ask', investigate: 'never', fix: 'never', ticket: 'never', 'next-slices': 'never' }, since, chosen: ['fix'] } } })
    add('ANCR-9501')
    const asked = await cardLike((card) => card.action === 'handover' && card.subjects.includes('ANCR-9501'))
    const said = await call<{ text: string; undo: { path: string; body: Record<string, unknown> } }>('POST', '/proposals/act', { ids: asked.options[0].ids, act: 'always', key: 'always-click-1' })
    expect(said.text).toContain('From now on "Hand frontend bugs over (Slack DM)" runs by itself in this project')
    expect(said.undo).toMatchObject({ path: '/api/autopilot/ask-again', body: { project: PROJECT, action: 'handover' } })
    expect(await table()).toMatchObject({ levels: { handover: 'self', fix: 'never', ticket: 'never' }, since, chosen: ['fix', 'handover'] })
    await vi.waitFor(() => expect(fresh('handover')).toMatchObject([{ subject: 'ANCR-9501', by: 'you' }]))
    await atRest()

    add('ANCR-9502')
    await run.passNow(PROJECT)
    expect((await queue()).map((item) => item.subject)).toEqual(['ANCR-9502'])
    expect((await cards()).some((card) => card.action === 'handover')).toBe(false)

    await call('POST', said.undo.path.replace('/api', ''), said.undo.body)
    expect(await queue()).toEqual([])
    expect(await table()).toMatchObject({ levels: { handover: 'ask' }, since })
    await cardLike((card) => card.action === 'handover' && card.subjects.includes('ANCR-9502'))
    // The same click arriving again must not switch it on again.
    await call('POST', '/proposals/act', { ids: asked.options[0].ids, act: 'always', key: 'always-click-1' })
    expect(await table()).toMatchObject({ levels: { handover: 'ask' } })
    expect(fresh('handover')).toHaveLength(1)
    await expect(call('POST', '/autopilot/ask-again', { project: PROJECT, action: 'nope' })).rejects.toThrow('Which action?')
  })

  it('never wrote to a real service', () => {
    expect(existsSync(path.join(root, 'outward.jsonl'))).toBe(true)
    expect(outward()).not.toContain('"action":"blocked"')
    expect((data<{ proposals: Proposal[] }>('proposals.json').proposals ?? []).every((proposal) => [PROJECT, 'ANCR-6668'].includes(proposal.project))).toBe(true)
  })
})

describe('the first start on a data folder from before the table', () => {
  it('keeps what each project did', async () => {
    const { firstStore } = await import('../../server/autopilot.ts')
    const store = firstStore({ A: { settings: { auto: true } }, B: { settings: { auto: false } } }, ['A', 'C'], '2026-12-13T00:00:00.000Z')
    expect([store.projects.A.levels.fix, store.projects.B.levels.fix, store.projects.C.levels.fix]).toEqual(['self', 'ask', 'self'])
    expect(store.projects.A.since).toBe('2026-12-13T00:00:00.000Z')
    expect(store.standalone.on).toBe(false)
    expect(firstStore(null, [], '').standalone.on).toBe(true)
  })
})
