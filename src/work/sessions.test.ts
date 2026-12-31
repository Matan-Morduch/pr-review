import { describe, expect, it } from 'vitest'
import type { MachineLoad } from '../hub/machinePick'
import { machinesLine, machinesText, MAX_SESSIONS_PER_RUN, openPlaced, placeSession, sessionRequests, sessionsNotice, sliceSessionStates, sliceSessions, waitingNotice } from './sessions'

const GB = 1024 ** 3
const load = (id: string, over: Partial<MachineLoad> = {}): MachineLoad => ({ id, reachable: true, problems: [], cpus: 8, load1: 1, freeMemBytes: 30 * GB, totalMemBytes: 64 * GB, freeDiskBytes: 200 * GB, sessions: 1, herdr: true, checkedAt: '2026-12-13T00:00:00Z', ...over })
const names = [
  { id: 'dev-vm', name: 'dev-vm' },
  { id: 'homebox', name: 'homebox' },
  { id: 'anchor-mac', name: 'anchor-mac' },
]
const line = (value: unknown) => `[session] ${JSON.stringify(value)}`
const request = { machine: 'homebox', name: 'ancr-1-s1', branch: 'matan/ancr-1-s1', base: 'matan/ancr-1', prompt: 'Build S1.' }

describe('sessionRequests', () => {
  it('reads each [session] line once per name, defaulting base to master', () => {
    const { base: _base, ...noBase } = request
    expect(sessionRequests([`Starting.\n${line(request)}\n${line({ ...request, prompt: 'again' })}`, line({ ...noBase, name: 'ancr-1-s2' })])).toEqual([request, { ...noBase, name: 'ancr-1-s2', base: 'master' }])
  })

  it('drops lines with unsafe names, branches or empty prompts', () => {
    expect(sessionRequests([line({ ...request, name: 'Bad Name' }), line({ ...request, branch: '--upload-pack=x' }), line({ ...request, base: '../etc' }), line({ ...request, prompt: ' ' }), '[session] {not json'])).toEqual([])
  })

  it('caps the sessions one answer can open', () => {
    const many = Array.from({ length: MAX_SESSIONS_PER_RUN + 3 }, (_, index) => line({ ...request, name: `s${index}` }))
    expect(sessionRequests(many)).toHaveLength(MAX_SESSIONS_PER_RUN)
  })
})

describe('placeSession', () => {
  it('keeps the machine Claude chose when it has herdr and room', () => {
    expect(placeSession('anchor-mac', [load('dev-vm', { freeMemBytes: 50 * GB }), load('anchor-mac', { freeMemBytes: 10 * GB })], names)).toEqual({ machine: 'anchor-mac' })
  })

  it('moves to the freest machine with herdr when the choice has none', () => {
    expect(placeSession('homebox', [load('homebox', { herdr: false, freeMemBytes: 60 * GB }), load('dev-vm', { freeMemBytes: 20 * GB }), load('anchor-mac', { freeMemBytes: 10 * GB })], names)).toEqual({ machine: 'dev-vm', moved: 'homebox cannot run a build' })
  })

  it('moves when the choice is unknown, not ready or full, and gives up when nothing fits', () => {
    expect(placeSession('nas', [load('dev-vm')], names)).toEqual({ machine: 'dev-vm', moved: 'nas is not one of the machines' })
    expect(placeSession('homebox', [load('homebox', { reachable: false, problems: ['does not answer'] }), load('dev-vm')], names)).toEqual({ machine: 'dev-vm', moved: 'homebox is not ready (does not answer)' })
    expect(placeSession('homebox', [load('homebox', { freeMemBytes: GB }), load('dev-vm')], names)).toEqual({ machine: 'dev-vm', moved: 'homebox has too little memory or disk free' })
    expect(placeSession('homebox', [load('homebox', { herdr: false })], names)).toEqual({ machine: null })
  })

  it('moves off a machine at 100% CPU even when it has memory, to the least busy one', () => {
    expect(placeSession('dev-vm', [load('dev-vm', { cpuUsed: 1, freeMemBytes: 60 * GB }), load('homebox', { cpuUsed: 0.13 }), load('anchor-mac', { cpuUsed: 0.53 })], names)).toEqual({ machine: 'homebox', moved: 'dev-vm is full: 100% busy, with a limit of 90%' })
  })

  it('moves off a machine used last while another one has room', () => {
    const mac = { id: 'mac', name: 'MacBook' }
    expect(placeSession('MacBook', [load('mac', { cpuUsed: 0, last: true }), load('homebox', { cpuUsed: 0.5 })], [...names, mac])).toEqual({ machine: 'homebox', moved: 'MacBook is used last and another machine has room' })
    expect(placeSession('MacBook', [load('mac', { cpuUsed: 0, last: true }), load('homebox', { cpuUsed: 0.95 })], [...names, mac])).toEqual({ machine: 'mac' })
  })
})

describe('machinesText', () => {
  it('lists each machine with its load, the freest one and the sessions already open', () => {
    const text = machinesText(
      [load('dev-vm', { freeMemBytes: 20 * GB, sessions: 13 }), load('homebox', { herdr: false }), load('anchor-mac', { reachable: false, problems: ['ssh failed'] })],
      names,
      [{ name: 'ancr-1-s1', machine: 'dev-vm', branch: 'b1', at: 'x' }, { name: 'ancr-1-s2', machine: 'dev-vm', branch: 'b2', at: 'x', error: 'boom' }],
      'dev-vm',
    )
    expect(text).toContain('you run on dev-vm')
    expect(text).toContain('- dev-vm: 20 GB memory free of 64, CPU 13% of 8 cores, 200 GB disk free, 13 Claude running')
    expect(text).toContain('- homebox: no herdr installed, so no sessions there')
    expect(text).toContain('- anchor-mac: not usable now (ssh failed)')
    expect(text).toContain('The freest is dev-vm.')
    expect(text).toContain('Sessions you opened: ancr-1-s1 on dev-vm (b1).')
  })

  it('says when no machine has room', () => {
    expect(machinesText([], names, [], 'dev-vm')).toContain('No machine has room for a new session right now.')
  })
})

describe('machinesLine', () => {
  it('names the freest machine and the ones that take no session, in one line', () => {
    const line = machinesLine([load('dev-vm'), load('homebox', { cpuUsed: 0.99 }), load('anchor-mac', { reachable: false, problems: ['ssh failed'] })], names, 'dev-vm')
    expect(line).toContain('freest is dev-vm')
    expect(line).toContain('no room on homebox, anchor-mac')
    expect(line).toContain('[session]')
    expect(line).not.toContain('\n')
    expect(line.length).toBeLessThan(260)
  })

  it('says when no machine has room, or nothing could be measured', () => {
    expect(machinesLine([load('homebox', { cpuUsed: 0.99 })], names, 'homebox')).toContain('no machine has room for a new session')
    expect(machinesLine([], names, 'homebox')).toContain('the load could not be measured')
  })
})

describe('what a lead is told about the line', () => {
  const now = Date.parse('2026-12-31T12:00:00Z')
  const waiting = [{ request: { ...request, name: 'ancr-1-s2' }, since: '', why: { kind: 'full' as const, machine: 'homebox', first: 'CRM team members', until: '2026-12-31T13:40:00Z' } }]
  it.each([
    ['in full', machinesText([load('homebox')], names, [], 'homebox', { waiting, low: true, now })],
    ['in short', machinesLine([load('homebox')], names, 'homebox', { waiting, low: true, now })],
  ])('%s: the rule for a low project, and what waits already', (_form, text) => {
    expect(text).toContain('This project has low priority: its session waits')
    expect(text).toContain('ancr-1-s2 (homebox is full, and CRM team members goes first. Starts by itself when there is room, in 1 h 40 min at the latest)')
    expect(text).toContain('do not write their [session] lines again')
    expect(text).toContain('do not call them failed')
  })
  it('a low project does not hear that its sessions move', () => {
    expect(machinesText([load('homebox')], names, [], 'homebox', { waiting: [], low: true, now })).not.toContain('it picks the freest one')
  })
  it('the notice says why it waits', () => {
    expect(waitingNotice(waiting, names, now)).toBe('ancr-1-s2 waits for room: homebox is full, and CRM team members goes first. Starts by itself when there is room, in 1 h 40 min at the latest.')
  })
})

describe('sessionsNotice', () => {
  it('says where each session opened, why it moved, and what failed', () => {
    expect(sessionsNotice([{ name: 'a', machine: 'homebox', branch: 'b', at: 'x', moved: 'dev-vm cannot run a build' }, { name: 'c', machine: 'dev-vm', branch: 'd', at: 'x', error: 'no room' }], names)).toBe(
      'Claude started a in a terminal on homebox, on branch b. Moved there because dev-vm cannot run a build.\nClaude could not start c: no room',
    )
  })
})

describe('sliceSessions', () => {
  const at = '2026-12-13T00:00:00.000Z'
  it('maps each slice to the latest session that opened under its name, skipping sessions that failed', () => {
    const sessions = [
      { name: 'ancr-1-s2', machine: 'dev-vm', branch: 'old', at },
      { name: 'ancr-1-s2', machine: 'anchor-mac', branch: 's2', at },
      { name: 'ancr-1-s3', machine: 'homebox', branch: 's3', at, error: 'herdr is not installed' },
    ]
    expect(sliceSessions(['S1', 'S2', 'S3'], sessions, 'ANCR-1')).toEqual({ S2: sessions[1] })
  })
})

describe('sliceSessionStates', () => {
  const at = '2026-12-13T11:32:00Z'
  it('reads the latest session of each slice: opening, open on a machine, or why it did not start', () => {
    const sessions = [
      { name: 'ancr-9363-s2', machine: 'anchor-mac', branch: 'b2', at, error: 'Claude did not start' },
      { name: 'ancr-9363-s2', machine: 'dev-vm', branch: 'b2', at },
      { name: 'ancr-9363-s3', machine: 'anchor-mac', branch: 'b3', at, error: 'herdr ETIMEDOUT' },
      { name: 'other-s4', machine: 'dev-vm', branch: 'b4', at },
    ]
    expect(sliceSessionStates(['S1', 'S2', 'S3', 'S4'], sessions, ['ancr-9363-s1'], 'ANCR-9363', names)).toEqual({
      S1: { state: 'opening', note: 'Claude is starting' },
      S2: { state: 'open', note: 'Claude works on it on dev-vm' },
      S3: { state: 'failed', note: 'Claude did not start on anchor-mac: herdr ETIMEDOUT' },
    })
  })

  it('a session being opened again wins over the one that failed', () => {
    expect(sliceSessionStates(['S1'], [{ name: 'ancr-1-s1', machine: 'anchor-mac', branch: 'b', at, error: 'x' }], ['ancr-1-s1'], 'ANCR-1', names).S1.state).toBe('opening')
  })
})

describe('openPlaced', () => {
  const loads = () => [load('dev-vm', { cpuUsed: 0.2 }), load('homebox', { cpuUsed: 0.4 }), load('anchor-mac', { cpuUsed: 0.6 })]

  it('opens on the placed machine when that works', async () => {
    const tried: string[] = []
    expect(await openPlaced({ machine: 'homebox' }, true, loads(), names, async (machine) => (tried.push(machine), {}))).toEqual({ machine: 'homebox' })
    expect(tried).toEqual(['homebox'])
  })

  it('tries once more on the next freest machine when the session did not open', async () => {
    const tried: string[] = []
    const result = await openPlaced({ machine: 'homebox' }, true, loads(), names, async (machine) => (tried.push(machine), machine === 'homebox' ? { error: 'Claude did not finish starting within 60 s' } : {}))
    expect(tried).toEqual(['homebox', 'dev-vm'])
    expect(result).toEqual({ machine: 'dev-vm', moved: 'the first try on homebox failed: Claude did not finish starting within 60 s' })
  })

  it('says both reasons when the second machine fails too, and tries no third', async () => {
    const tried: string[] = []
    const result = await openPlaced({ machine: 'homebox' }, true, loads(), names, async (machine) => (tried.push(machine), { error: `boom on ${machine}` }))
    expect(tried).toEqual(['homebox', 'dev-vm'])
    expect(result).toEqual({ machine: 'dev-vm', error: 'boom on dev-vm (the first try on homebox failed too: boom on homebox)' })
  })

  it('does not try another machine for a problem that is the same everywhere', async () => {
    const tried: string[] = []
    const result = await openPlaced({ machine: 'homebox' }, true, loads(), names, async (machine) => (tried.push(machine), { error: 'the branch matan/ancr-1 is not on GitHub; push it first' }))
    expect(tried).toEqual(['homebox'])
    expect(result.error).toContain('not on GitHub')
  })

  it('a session that may not move stays with its one try', async () => {
    const tried: string[] = []
    expect(await openPlaced({ machine: 'homebox' }, false, loads(), names, async (machine) => (tried.push(machine), { error: 'boom' }))).toEqual({ machine: 'homebox', error: 'boom' })
    expect(tried).toEqual(['homebox'])
  })
})
