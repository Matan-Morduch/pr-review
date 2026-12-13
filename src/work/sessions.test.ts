import { describe, expect, it } from 'vitest'
import type { MachineLoad } from '../hub/machinePick'
import { machinesText, MAX_SESSIONS_PER_RUN, placeSession, sessionRequests, sessionsNotice, sliceSessionStates, sliceSessions } from './sessions'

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
    expect(placeSession('homebox', [load('homebox', { herdr: false, freeMemBytes: 60 * GB }), load('dev-vm', { freeMemBytes: 20 * GB }), load('anchor-mac', { freeMemBytes: 10 * GB })], names)).toEqual({ machine: 'dev-vm', moved: 'homebox has no herdr' })
  })

  it('moves when the choice is unknown, not ready or full, and gives up when nothing fits', () => {
    expect(placeSession('nas', [load('dev-vm')], names)).toEqual({ machine: 'dev-vm', moved: 'nas is not one of the machines' })
    expect(placeSession('homebox', [load('homebox', { reachable: false, problems: ['does not answer'] }), load('dev-vm')], names)).toEqual({ machine: 'dev-vm', moved: 'homebox is not ready (does not answer)' })
    expect(placeSession('homebox', [load('homebox', { freeMemBytes: GB }), load('dev-vm')], names)).toEqual({ machine: 'dev-vm', moved: 'homebox has too little memory or disk free' })
    expect(placeSession('homebox', [load('homebox', { herdr: false })], names)).toEqual({ machine: null })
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

describe('sessionsNotice', () => {
  it('says where each session opened, why it moved, and what failed', () => {
    expect(sessionsNotice([{ name: 'a', machine: 'homebox', branch: 'b', at: 'x', moved: 'dev-vm has no herdr' }, { name: 'c', machine: 'dev-vm', branch: 'd', at: 'x', error: 'no room' }], names)).toBe(
      'Opened a on homebox in herdr, on branch b. Moved there because dev-vm has no herdr.\nCould not open c: no room',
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
      S1: { state: 'opening', note: 'opening a Claude session' },
      S2: { state: 'open', note: 'in a Claude session on dev-vm' },
      S3: { state: 'failed', note: 'the session on anchor-mac did not start: herdr ETIMEDOUT' },
    })
  })

  it('a session being opened again wins over the one that failed', () => {
    expect(sliceSessionStates(['S1'], [{ name: 'ancr-1-s1', machine: 'anchor-mac', branch: 'b', at, error: 'x' }], ['ancr-1-s1'], 'ANCR-1', names).S1.state).toBe('opening')
  })
})
