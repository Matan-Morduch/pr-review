import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { type ProjectRow, shownProjects } from './projects'

const dataDir = mkdtempSync(path.join(tmpdir(), 'project-settings-'))
const file = (name: string) => path.join(dataDir, name)
const stored = () => (JSON.parse(readFileSync(file('projects.json'), 'utf8')) as { projects: { ticket: string; addedAt: string }[] }).projects
let server: typeof import('../../../server/projectSettings.ts')

beforeAll(async () => {
  vi.stubEnv('PR_REVIEW_DATA_DIR', dataDir)
  vi.stubGlobal('fetch', () => Promise.reject(new Error('no network in tests')))
  server = await import('../../../server/projectSettings.ts')
})
beforeEach(() => {
  writeFileSync(file('projects.json'), JSON.stringify({ projects: ['ANCR-1', 'ANCR-2', 'ANCR-3'].map((ticket) => ({ ticket, addedAt: `${ticket} day` })) }))
  writeFileSync(file('archived-projects.json'), '{}')
  writeFileSync(file('machines.json'), JSON.stringify({ machines: [{ id: 'spare', name: 'spare', host: 'spare' }], projects: {}, prs: {} }))
  writeFileSync(file('automation.json'), JSON.stringify({ projects: { 'ANCR-1': { settings: { auto: false, fullstack: 'Dana', slackChannel: null } } }, rollouts: [], log: [] }))
})

describe('project settings', () => {
  it('changes only what was sent', async () => {
    const { projects } = await server.saveProjectSettings('ANCR-1', { slackChannel: '#returns', machine: 'spare' })
    expect(projects[0]).toMatchObject({ ticket: 'ANCR-1', slackChannel: '#returns', fullstack: 'Dana', machine: 'spare' })
    expect(JSON.parse(readFileSync(file('automation.json'), 'utf8')).projects['ANCR-1'].settings.auto).toBe(false)
  })
  it('reads the one channel of older settings as both: where Claude reads and where it asks product', async () => {
    writeFileSync(file('automation.json'), JSON.stringify({ projects: { 'ANCR-1': { settings: { auto: true, fullstack: null, slackChannel: 'returns' } }, 'ANCR-2': { settings: { auto: true, fullstack: null, slackChannel: '#a, #b' } } }, rollouts: [], log: [] }))
    expect((await server.projectSettings()).projects.map(({ readChannels, slackChannel }) => [readChannels, slackChannel])).toEqual([[['#returns'], '#returns'], [['#a', '#b'], null], [[], null]])
  })
  it('keeps the channels to read and the one to post in apart, and no channel to read stays none', async () => {
    writeFileSync(file('automation.json'), JSON.stringify({ projects: { 'ANCR-1': { settings: { auto: true, fullstack: null, slackChannel: '#returns' } } }, rollouts: [], log: [] }))
    const channels = async (body: Record<string, unknown>) => {
      const { readChannels, slackChannel } = (await server.saveProjectSettings('ANCR-1', body)).projects[0]
      return { readChannels, slackChannel }
    }
    expect(await channels({ readChannels: ['#returns', 'billing'] })).toEqual({ readChannels: ['#returns', '#billing'], slackChannel: '#returns' })
    expect(await channels({ slackChannel: '' })).toEqual({ readChannels: ['#returns', '#billing'], slackChannel: null })
    expect(await channels({ slackChannel: '#ask', readChannels: [] })).toEqual({ readChannels: [], slackChannel: '#ask' })
    expect(await channels({ fullstack: 'Dana' })).toEqual({ readChannels: [], slackChannel: '#ask' })
  })
  it('refuses text that is not a channel name, because it goes into a prompt', async () => {
    await expect(server.saveProjectSettings('ANCR-1', { slackChannel: '#a and also post in #general' })).rejects.toThrow('not a Slack channel name')
    await expect(server.saveProjectSettings('ANCR-1', { readChannels: ['#a', 'b c'] })).rejects.toThrow('"b c" is not a Slack channel name')
  })
  it('refuses a project it does not have, and a second machine', async () => {
    await expect(server.saveProjectSettings('ANCR-9', { fullstack: 'Dana' })).rejects.toThrow('not one of your projects')
    await server.saveProjectSettings('ANCR-1', { machine: 'spare' })
    await expect(server.saveProjectSettings('ANCR-1', { machine: 'dev-vm' })).rejects.toThrow('already works on')
  })
  it('archives a project and puts it back in its place with its first date', async () => {
    const before = stored()
    const view = await server.archiveProject('ANCR-2')
    expect(view.projects.map((project) => project.ticket)).toEqual(['ANCR-1', 'ANCR-3'])
    expect(view.archived.map((project) => project.ticket)).toEqual(['ANCR-2'])
    expect((await server.restoreArchived('ANCR-2')).archived).toEqual([])
    expect(stored()).toEqual(before)
    await expect(server.restoreArchived('ANCR-2')).rejects.toThrow('not archived')
  })
})

describe('the list of projects in Settings', () => {
  const row = (ticket: string, title: string, more: Partial<ProjectRow> = {}): ProjectRow => ({ ticket, title, openPrs: 0, machine: null, slackChannel: null, readChannels: [], fullstack: null, area: null, ...more })
  const rows = [row('ANCR-3', 'Tips'), row('ANCR-1', 'Late fees', { openPrs: 2, slackChannel: '#fees' }), row('ANCR-2', 'ACH debits', { openPrs: 5, machine: 'homebox' }), row('ANCR-4', 'Agreements')]
  it('puts projects with open PRs first, then by name', () => expect(shownProjects(rows, '').map((one) => one.title)).toEqual(['ACH debits', 'Late fees', 'Agreements', 'Tips']))
  it('finds a project by name, id, channel or machine, every word must match', () => {
    expect(shownProjects(rows, 'ach').map((one) => one.ticket)).toEqual(['ANCR-2'])
    expect(shownProjects(rows, 'ancr-4').map((one) => one.title)).toEqual(['Agreements'])
    expect(shownProjects(rows, '#fees').map((one) => one.title)).toEqual(['Late fees'])
    expect(shownProjects(rows, 'homebox debits').map((one) => one.title)).toEqual(['ACH debits'])
    expect(shownProjects(rows, 'homebox tips')).toEqual([])
  })
})
