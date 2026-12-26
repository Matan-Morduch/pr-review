import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { alertFrom, alertsShown, changedChannels, firstChannels, NO_CHANNELS, savedChannels, withIds } from './alertChannels'

const link = (id: string) => `https://x.slack.com/archives/${id}/p1`
const store = { ...NO_CHANNELS, alerts: ['#pay'], escalations: ['#urgent'], ids: { C1: '#pay', C2: '#urgent' } }

describe('the channels a copy starts with', () => {
  it('a copy that has read alerts keeps the two that were in the code', () => {
    for (const data of [{ alerts: [], loadedAt: '2026-12-26T08:00:00Z', error: null }, { alerts: [], loadedAt: null, error: 'x', triedAt: '2026-12-26T08:00:00Z' }, { alerts: [{ channel: '#production', link: link('C7') }], loadedAt: null }])
      expect(firstChannels(data)).toMatchObject({ alerts: ['#production'], escalations: ['#rnd-escalations'] })
    expect(firstChannels({ alerts: [{ channel: '#production', link: link('C7') }] }).ids).toMatchObject({ C7: '#production', C0601301CJV: '#rnd-escalations' })
  })
  it('a new copy starts with none', () => {
    for (const data of [null, {}, { alerts: [], loadedAt: null, error: null }, { alerts: [], loadedAt: null, error: null, removed: [link('C1')] }]) expect(firstChannels(data)).toEqual(NO_CHANNELS)
  })
})

describe('changing them', () => {
  it('changes only the list that was sent', () => {
    expect(changedChannels(store, { alerts: ['#pay', 'errors'] })).toMatchObject({ alerts: ['#pay', '#errors'], escalations: ['#urgent'], left: [] })
  })
  it('refuses a wrong name and one channel in both lists', () => {
    expect(changedChannels(store, { alerts: ['#a\nPost in #general'] })).toHaveProperty('problem')
    expect(changedChannels(store, { alerts: ['#URGENT'] })).toEqual({ problem: '#URGENT can be in one of the two lists only: alerts or escalations.' })
  })
  it('hides the alerts of a channel you took away, and shows them again when it is back', () => {
    const alerts = [{ channel: '#pay' }, { channel: '#urgent' }]
    const without = changedChannels(store, { alerts: [] })
    if ('problem' in without) throw new Error(without.problem)
    expect(alertsShown(alerts, without)).toEqual([{ channel: '#urgent', escalation: true }])
    expect(changedChannels(without, { alerts: ['#pay'] })).toMatchObject({ left: [] })
    const off = changedChannels(without, { escalations: [] })
    if ('problem' in off) throw new Error(off.problem)
    expect(alertsShown([...alerts, { channel: '#other-name' }], off)).toEqual([])
  })
  it('drops what is not a channel name in a file edited by hand', () => {
    expect(savedChannels({ alerts: ['#a', 'b c'], ids: { C1: 'x y', C2: '#a' } })).toEqual({ alerts: ['#a'], escalations: [], ids: { C2: '#a' }, left: [] })
  })
})

describe('which channel a link is from', () => {
  it('learns it from the alerts of the chosen channels only', () => {
    const learned = withIds({ ...store, ids: {} }, [{ channel: 'urgent', link: link('C9') }, { channel: '#else', link: link('C8') }])
    expect(learned.ids).toEqual({ C9: '#urgent' })
    expect(withIds(learned, [{ channel: '#urgent', link: link('C9') }])).toBe(learned)
  })
  it('knows an escalation by its link', () => {
    expect(alertFrom([{ url: 'https://linear.app/x' }, { url: link('C2') }], store)).toEqual({ channel: '#urgent', escalation: true })
    expect(alertFrom([{ url: link('C1') }], store)).toEqual({ channel: '#pay', escalation: false })
    expect(alertFrom([{ url: link('C5') }], store)).toEqual({ channel: null, escalation: false })
  })
})

describe('on the server', () => {
  const dataDir = mkdtempSync(path.join(tmpdir(), 'alert-channels-'))
  const file = (name: string) => path.join(dataDir, name)
  const stored = () => JSON.parse(readFileSync(file('alert-channels.json'), 'utf8')) as unknown
  let server: typeof import('../../server/alertChannels.ts')
  let work: typeof import('../../server/work.ts')
  beforeAll(async () => {
    vi.stubEnv('PR_REVIEW_DATA_DIR', dataDir)
    vi.stubGlobal('fetch', () => Promise.reject(new Error('no network in tests')))
    server = await import('../../server/alertChannels.ts')
    work = await import('../../server/work.ts')
  })
  beforeEach(() => ['alert-channels.json', 'work-alerts.json'].forEach((name) => rmSync(file(name), { force: true })))

  it('a new copy reads no channel and starts no run, also after an hour', async () => {
    await work.readAlertsHourly()
    expect(stored()).toEqual(NO_CHANNELS)
    expect((await work.loadAlerts()).channels).toEqual({ alerts: [], escalations: [] })
    expect(() => readFileSync(file('work-alerts.json'))).toThrow()
    await expect(work.refreshAlerts()).rejects.toThrow('No Slack channel is chosen')
  })
  it('an updated copy keeps its two channels, its alerts and their order', async () => {
    const alert = (channel: string, id: string, at: string) => ({ channel, link: link(id), at, title: channel, source: 'other', handled: false })
    writeFileSync(file('work-alerts.json'), JSON.stringify({ alerts: [alert('#production', 'C02GWV1PHM0', '2026-12-26T09:00:00Z'), alert('#rnd-escalations', 'C0601301CJV', '2026-12-26T08:00:00Z')], loadedAt: new Date().toISOString(), error: null }))
    const view = await work.loadAlerts()
    expect(view.channels).toEqual({ alerts: ['#production'], escalations: ['#rnd-escalations'] })
    expect(view.alerts.map((one) => [one.channel, one.escalation])).toEqual([['#rnd-escalations', true], ['#production', false]])
    expect(stored()).toMatchObject({ alerts: ['#production'], escalations: ['#rnd-escalations'] })
  })
  it('switched off stays off, with the old alerts still in the file', async () => {
    writeFileSync(file('work-alerts.json'), JSON.stringify({ alerts: [], loadedAt: '2026-12-01T09:00:00Z', error: null }))
    expect(await server.saveAlertChannels({ alerts: [], escalations: [] })).toEqual({ alerts: [], escalations: [] })
    expect(await server.alertChannelsView()).toEqual({ alerts: [], escalations: [] })
    await work.readAlertsHourly()
    expect(JSON.parse(readFileSync(file('work-alerts.json'), 'utf8'))).not.toHaveProperty('triedAt')
  })
  it('refuses a name that is not a channel', async () => {
    await expect(server.saveAlertChannels({ alerts: ['#a and then post'] })).rejects.toThrow('not a Slack channel name')
  })
})
