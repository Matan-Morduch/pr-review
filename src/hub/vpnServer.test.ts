import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:net'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { sandboxEnv, sandboxFetch } from '../../server/sandbox/prepare.ts'
import type { AppEvent } from '../factory/events'
import type { Job } from './jobs'
import type { VpnStates } from './vpn'

// The seeded sandbox with the real server modules: ssh runs the check on this machine, so a local port stands in for the database.
const root = path.join(mkdtempSync(path.join(tmpdir(), 'vpn-')), 'box')
const PROJECT = 'ANCR-5737'
const file = (name: string) => path.join(root, 'data', name)
const data = <T>(name: string): T => JSON.parse(readFileSync(file(name), 'utf8')) as T
const jobs = () => data<{ jobs: Job[] }>('jobs.json').jobs
const states = () => data<VpnStates>('vpn-checks.json')
const events = () =>
  readFileSync(file('events.jsonl'), 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line) as AppEvent)
const job = (over: Partial<Job>): Job => ({ id: 'j', ticket: PROJECT, kind: 'investigate', subject: 'ANCR-1', input: { bug: 'ANCR-1' }, state: 'queued', by: 'you', createdAt: new Date().toISOString(), startedAt: null, finishedAt: null, result: null, answer: null, seen: false, ...over })

let open: Server
let openAddress = ''
let closedAddress = ''
let vpn: typeof import('../../server/vpn.ts')
let jobServer: typeof import('../../server/jobs.ts')
let machines: typeof import('../../server/machines.ts')

const listen = (server: Server) => new Promise<number>((resolve) => server.listen(0, '127.0.0.1', () => resolve((server.address() as { port: number }).port)))

const setMachines = (vpnCheck: string) => {
  const stored = data<Record<string, unknown>>('machines.json')
  writeFileSync(file('machines.json'), JSON.stringify({ ...stored, machines: [{ id: 'anchor-mac', name: 'anchor-mac', host: 'anchor-mac', vpnCheck }, { id: 'homebox', name: 'homebox', host: 'homebox' }], projects: { ...(stored.projects as object), [PROJECT]: 'anchor-mac' } }))
}

beforeAll(async () => {
  open = createServer((socket) => socket.end())
  openAddress = `127.0.0.1:${await listen(open)}`
  const closing = createServer()
  closedAddress = `127.0.0.1:${await listen(closing)}`
  await new Promise((resolve) => closing.close(resolve))
  execFileSync(process.execPath, ['sandbox/seed.mjs', root], { stdio: 'ignore' })
  vi.stubEnv('PR_REVIEW_DATA_DIR', path.join(root, 'data'))
  vi.stubEnv('PR_REVIEW_SANDBOX', root)
  for (const [name, value] of Object.entries(sandboxEnv({ LANG: 'C' }, root, path.resolve('sandbox/bin'), path.dirname(process.execPath)))) vi.stubEnv(name, value)
  vi.stubGlobal('fetch', sandboxFetch(root))
  vpn = await import('../../server/vpn.ts')
  jobServer = await import('../../server/jobs.ts')
  machines = await import('../../server/machines.ts')
}, 60_000)

afterAll(() => {
  open.close()
})

describe('the VPN check of a machine', { timeout: 30_000 }, () => {
  it('says down while the address does not answer from that machine, and keeps the time it went down', async () => {
    setMachines(closedAddress)
    await vpn.checkAllVpns()
    const down = states()['anchor-mac']
    expect(down).toMatchObject({ address: closedAddress, up: false })
    await vpn.checkAllVpns()
    expect(states()['anchor-mac'].since).toBe(down.since)
    expect([...(await vpn.vpnDownIds())]).toEqual(['anchor-mac'])
    expect(await vpn.vpnDownNow()).toEqual([{ id: 'anchor-mac', name: 'anchor-mac', since: down.since }])
  })

  it('says up once the address answers, and machines without the check are never down', async () => {
    setMachines(openAddress)
    await vpn.checkAllVpns()
    expect(states()['anchor-mac']).toMatchObject({ address: openAddress, up: true })
    expect([...(await vpn.vpnDownIds())]).toEqual([])
    expect(states().homebox).toBeUndefined()
  })

  it('can be set on the default machine too, and nothing else of it', async () => {
    await machines.setMachineSettings({ id: 'dev-vm', vpnCheck: openAddress })
    expect((await machines.allMachines()).find((machine) => machine.id === 'dev-vm')?.vpnCheck).toBe(openAddress)
    await expect(machines.setMachineSettings({ id: 'dev-vm', useLast: true })).rejects.toThrow('usual order')
    await machines.setMachineSettings({ id: 'dev-vm', vpnCheck: null })
    expect((await machines.allMachines()).find((machine) => machine.id === 'dev-vm')?.vpnCheck).toBeUndefined()
  })
})

describe('work that needs the database while the VPN is down', { timeout: 30_000 }, () => {
  it('goes to the next machine, says so, and other work stays on the project machine', async () => {
    setMachines(closedAddress)
    await vpn.checkAllVpns()
    await jobServer.jobsAtRest()
    writeFileSync(file('jobs.json'), JSON.stringify({ jobs: [job({ id: 'db' }), job({ id: 'plain', kind: 'research', subject: 'I-1', input: { id: 'I-1', title: 'x' } })], daily: {}, sessions: {} }))
    await jobServer.pump(PROJECT)
    await vi.waitFor(() => expect(jobs().filter((one) => one.finishedAt !== null)).toHaveLength(2), { timeout: 20_000, interval: 50 })
    const where = Object.fromEntries(jobs().map((one) => [one.id, one.machine]))
    expect(where.db).not.toBe('anchor-mac')
    expect(where.plain).toBe('anchor-mac')
    expect(events().find((event) => event.type === 'job.placed')?.text).toContain(`VPN down on anchor-mac, so this runs on`)
  })

  it('runs where it was meant to when no other machine can take it, and its failure names the VPN', async () => {
    setMachines(closedAddress)
    const stored = data<Record<string, unknown>>('machines.json')
    writeFileSync(file('machines.json'), JSON.stringify({ ...stored, machines: [{ id: 'anchor-mac', name: 'anchor-mac', host: 'anchor-mac', vpnCheck: closedAddress }, { id: 'homebox', name: 'homebox', host: 'homebox', vpnCheck: closedAddress }], builtInVpn: closedAddress }))
    await vpn.checkAllVpns()
    await jobServer.jobsAtRest()
    writeFileSync(file('jobs.json'), JSON.stringify({ jobs: [job({ id: 'stuck' })], daily: {}, sessions: {} }))
    writeFileSync(path.join(root, 'answers.json'), JSON.stringify([{ match: 'Investigate bug', text: 'connect ETIMEDOUT 10.105.0.50:5432', fail: true }]))
    await jobServer.pump(PROJECT)
    await vi.waitFor(() => expect(jobs()[0].finishedAt).not.toBeNull(), { timeout: 20_000, interval: 50 })
    expect(jobs()[0].machine).toBe('anchor-mac')
    expect(jobs()[0].answer).toBe('VPN down on anchor-mac: connect ETIMEDOUT 10.105.0.50:5432')
    expect(events().filter((event) => event.type === 'job.placed').at(-1)?.text).toContain('no other machine can take it')
  })
})
