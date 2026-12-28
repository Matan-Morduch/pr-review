import { mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { sandboxEnv } from '../../server/sandbox/prepare.ts'
import { awayAfter, isDue, LOOK_EVERY_MS, skillsAfter, stateOfSkills } from './teamSkills'

const NOW = Date.parse('2026-12-28T12:00:00.000Z')
const AT = new Date(NOW).toISOString()
const REVIEW = 'leeor-perform-code-review@dev-claude-plugins'

describe('when a machine is asked again', () => {
  const known = skillsAfter(undefined, { before: { [REVIEW]: '0.2.0' }, after: { [REVIEW]: '0.2.0' }, problem: null }, AT)
  it('every hour, and at once when it was never asked', () => {
    expect(isDue(undefined, NOW)).toBe(true)
    expect(isDue(known, NOW + LOOK_EVERY_MS - 1)).toBe(false)
    expect(isDue(known, NOW + LOOK_EVERY_MS)).toBe(true)
  })
  it('with every tick while it is away, so it catches up when it wakes', () => {
    expect(isDue(awayAfter(known, 'no answer', AT), NOW + 1)).toBe(true)
  })
  it('only every hour when its list could not be read', () => {
    expect(isDue(skillsAfter(known, { before: {}, after: {}, problem: 'no access' }, AT), NOW + 1)).toBe(false)
  })
})

describe('what is kept', () => {
  const updated = skillsAfter(undefined, { before: { [REVIEW]: '0.1.0' }, after: { [REVIEW]: '0.2.0' }, problem: null }, AT)
  it('the last change stays until there is a newer one', () => {
    expect(updated.changes).toEqual([{ id: REVIEW, from: '0.1.0', to: '0.2.0', at: AT }])
    expect(skillsAfter(updated, { before: { [REVIEW]: '0.2.0' }, after: { [REVIEW]: '0.2.0' }, problem: null }, AT).changes).toEqual(updated.changes)
  })
  it('never says newest after a look that failed, and keeps when it last worked', () => {
    const later = new Date(NOW + 1000).toISOString()
    const failed = skillsAfter(updated, { before: {}, after: updated.versions, problem: 'no access' }, later)
    expect([stateOfSkills(failed), failed.checkedAt]).toEqual(['failed', AT])
    const away = awayAfter(updated, 'no answer', later)
    expect([stateOfSkills(away), away.checkedAt, away.versions]).toEqual(['away', AT, updated.versions])
    expect(stateOfSkills(updated)).toBe('newest')
    expect(stateOfSkills(undefined)).toBe('unknown')
  })
})

// The real server module and script, through the sandbox ssh and its made-up claude.
const root = realpathSync(mkdtempSync(path.join(tmpdir(), 'team-skills-')))
const data = path.join(root, 'data')
let count = 0
let host = ''
let server: typeof import('../../server/teamSkills.ts')
const file = (name: string) => path.join(root, 'home', host, '.claude', 'plugins', name)
const put = (name: string, value: unknown) => writeFileSync(file(name), JSON.stringify(value))
const installed = () => JSON.parse(readFileSync(file('installed_plugins.json'), 'utf8')).plugins

beforeAll(async () => {
  mkdirSync(data, { recursive: true })
  vi.stubEnv('PR_REVIEW_DATA_DIR', data)
  vi.stubEnv('PR_REVIEW_SANDBOX', root)
  for (const [name, value] of Object.entries(sandboxEnv({ LANG: 'C' }, root, path.resolve('sandbox/bin'), path.dirname(process.execPath)))) vi.stubEnv(name, value)
  server = await import('../../server/teamSkills.ts')
})
beforeEach(() => {
  count += 1
  host = `box-${count}`
  mkdirSync(path.dirname(file('x')), { recursive: true })
  writeFileSync(path.join(data, 'machines.json'), JSON.stringify({ machines: [{ id: host, name: host, host }], projects: {}, prs: {} }))
})
const mine = async () => (await server.updateTeamSkills()).machines.find((machine) => machine.id === host)?.skills

describe('updating a machine', { timeout: 30_000 }, () => {
  it('brings the team list and every list you set to update by itself to the newest, and leaves the others alone', async () => {
    put('known_marketplaces.json', { 'dev-claude-plugins': {}, mine: { autoUpdate: true }, other: {} })
    put('installed_plugins.json', { version: 2, plugins: { [REVIEW]: [{ scope: 'user', version: '0.1.0' }], 'a@mine': [{ scope: 'user', version: '1' }], 'b@other': [{ scope: 'user', version: '1' }], 'c@mine': [{ scope: 'project', version: '1' }] } })
    put('newest.json', { [REVIEW]: '0.2.0', 'a@mine': '2', 'b@other': '2', 'c@mine': '2' })
    expect(await mine()).toMatchObject({ versions: { [REVIEW]: '0.2.0', 'a@mine': '2' }, problem: null, away: false, changes: [{ id: REVIEW, from: '0.1.0', to: '0.2.0' }, { id: 'a@mine', from: '1', to: '2' }] })
    expect([installed()['b@other'][0].version, installed()['c@mine'][0].version]).toEqual(['1', '1'])
  })
  it('respects a team list you set not to update', async () => {
    put('known_marketplaces.json', { 'dev-claude-plugins': { autoUpdate: false } })
    put('installed_plugins.json', { version: 2, plugins: { [REVIEW]: [{ scope: 'user', version: '0.1.0' }] } })
    put('newest.json', { [REVIEW]: '0.2.0' })
    expect(await mine()).toMatchObject({ versions: {}, problem: null })
    expect(installed()[REVIEW][0].version).toBe('0.1.0')
  })
  it('says why when the list cannot be fetched', async () => {
    put('known_marketplaces.json', { 'dev-claude-plugins': {} })
    put('installed_plugins.json', { version: 2, plugins: { [REVIEW]: [{ scope: 'user', version: '0.1.0' }] } })
    put('newest.json', { fails: 'Permission denied' })
    expect(await mine()).toMatchObject({ versions: { [REVIEW]: '0.1.0' }, problem: 'dev-claude-plugins: Permission denied', checkedAt: null })
  })
  it('a machine without plugins has none', async () => {
    expect(stateOfSkills(await mine())).toBe('none')
  })
})
