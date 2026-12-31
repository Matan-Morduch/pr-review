import { describe, expect, it } from 'vitest'
import { CPU_RULES } from '../../server/cpuGroupsScript.ts'
import { type Claims, CPU_WEIGHTS } from './cpuShare'

interface Process {
  pid: number
  ppid: number
  start: string
  name: string
  claude: boolean
  id: string | null
  cwd: string | null
  group: string
  slow?: boolean
}
interface Step {
  ticket: string
  unit: string
  exists: boolean
  weight: number
  change: boolean
  pids: { pid: number; start: string }[]
}
type Brief = { pid: number; start: string }[]
interface Rules {
  ownersOf: (processes: Process[], claims: Claims, home: string) => Map<number, string>
  groupPlan: (processes: Process[], owners: Map<number, string>, levels: Record<string, string>, units: Record<string, number | null>, weights: typeof CPU_WEIGHTS) => Step[]
  slowPlan: (processes: Process[], owners: Map<number, string>, levels: Record<string, string>, slowed: Brief) => { slow: Brief; free: Brief; keep: Brief }
}
const rules = new Function(`${CPU_RULES}; return { ownersOf, groupPlan, slowPlan }`)() as Rules

const HOME = '/home/m'
const SESSIONS = `${HOME}/pr-review-work/sessions`
const ID = '9a26c320-337f-404b-a097-0a2d80325f9b'
const NO_CLAIMS: Claims = { ids: {}, folders: [], tickets: {} }
const one = (pid: number, ppid: number, over: Partial<Process> = {}): Process => ({ pid, ppid, start: `s${pid}`, name: 'node', claude: false, id: null, cwd: HOME, group: 'herdr.service', ...over })
const claude = (pid: number, ppid: number, over: Partial<Process> = {}): Process => one(pid, ppid, { name: 'claude', claude: true, ...over })
const owners = (processes: Process[], claims: Partial<Claims> = {}) => Object.fromEntries(rules.ownersOf(processes, { ...NO_CLAIMS, ...claims }, HOME))

describe('which processes belong to a project', () => {
  it('takes the Claude session, all it started, and what left the tree but runs in its folder', () => {
    const cwd = `${SESSIONS}/ancr-2713-log-texts`
    expect(owners([claude(10, 1, { cwd }), one(11, 10, { cwd: '/tmp' }), one(12, 11, { cwd: '/' }), one(20, 1, { cwd: `${cwd}/packages` }), one(30, 1)])).toEqual({ 10: 'ANCR-2713', 11: 'ANCR-2713', 12: 'ANCR-2713', 20: 'ANCR-2713' })
  })

  it('never takes a longer ticket number for a shorter one', () => {
    expect(owners([claude(1, 0, { cwd: `${SESSIONS}/ancr-27130-s1` }), claude(2, 0, { cwd: `${SESSIONS}/ancr-2713-s1` }), claude(3, 0, { cwd: `${SESSIONS}/ancr-2713` }), claude(4, 0, { cwd: `${SESSIONS}/ancr-2713b-s1` })])).toEqual({ 1: 'ANCR-27130', 2: 'ANCR-2713', 3: 'ANCR-2713' })
  })

  it('counts a session of a sub-ticket for its project', () => {
    expect(owners([claude(1, 0, { cwd: `${SESSIONS}/ancr-5000-fix` })], { tickets: { 'ANCR-5000': 'ANCR-2713' } })).toEqual({ 1: 'ANCR-2713' })
  })

  it('knows a run by its session id wherever it runs, and by the folder the app gave it', () => {
    const claims = { ids: { [ID]: 'ANCR-1' }, folders: [{ folder: '~/pr-review-work/w-abc123', project: 'ANCR-2' }] }
    expect(owners([claude(1, 0, { id: ID, cwd: `${HOME}/mono` }), one(2, 1), claude(3, 0, { cwd: `${HOME}/pr-review-work/w-abc123/go` }), claude(4, 0, { cwd: `${HOME}/pr-review-work/w-abc1234` })], claims)).toEqual({ 1: 'ANCR-1', 2: 'ANCR-1', 3: 'ANCR-2' })
  })

  it('does not make your own clone a place of a project', () => {
    const claims = { folders: [{ folder: `${HOME}/mono`, project: 'ANCR-1' }, { folder: `${HOME}/pr-review-work/sessions`, project: 'ANCR-1' }, { folder: '~/pr-review-work/', project: 'ANCR-1' }] }
    expect(owners([one(1, 0, { cwd: `${HOME}/mono`, name: 'zsh' }), claude(2, 0, { cwd: `${HOME}/mono` }), one(3, 0, { cwd: `${HOME}/pr-review-work/other` })], claims)).toEqual({})
  })

  it('leaves herdr, tmux and what they started for others alone, also when they stand in the folder', () => {
    const cwd = `${SESSIONS}/ancr-1-s1`
    const found = owners([one(5, 1, { name: 'herdr', cwd }), one(6, 1, { name: 'tmux: server', cwd }), one(7, 5, { name: 'zsh' }), one(8, 6, { name: 'bash', cwd }), claude(9, 7, { cwd }), one(10, 9, { name: 'tmux: server', cwd }), one(11, 10, { name: 'zsh' }), one(12, 1, { name: 'sshd', cwd })])
    expect(found).toEqual({ 8: 'ANCR-1', 9: 'ANCR-1' })
  })

  it('does not take your own Claude because its terminal stands in the folder', () => {
    const cwd = `${SESSIONS}/ancr-1-s1`
    expect(owners([one(1, 0, { name: 'zsh', cwd }), claude(2, 1, { cwd: `${HOME}/notes` }), one(3, 2)])).toEqual({ 1: 'ANCR-1' })
  })

  it('keeps a Claude that a session started with the session', () => {
    expect(owners([claude(1, 0, { cwd: `${SESSIONS}/ancr-1-s1` }), claude(2, 1, { cwd: '/tmp' })])).toEqual({ 1: 'ANCR-1', 2: 'ANCR-1' })
  })
})

describe('the CPU groups on Linux', () => {
  const processes = [claude(1, 0), claude(2, 0), one(3, 2), one(9, 0)]
  const owned = new Map([[1, 'ANCR-1'], [2, 'ANCR-2'], [3, 'ANCR-2']])

  it('gives every project a group while one of them is high or low', () => {
    expect(rules.groupPlan(processes, owned, { 'ANCR-1': 'high' }, {}, CPU_WEIGHTS)).toEqual([
      { ticket: 'ANCR-1', unit: 'pr-review-cpu-ancr-1.scope', exists: false, weight: 1000, change: false, pids: [{ pid: 1, start: 's1' }] },
      { ticket: 'ANCR-2', unit: 'pr-review-cpu-ancr-2.scope', exists: false, weight: 100, change: false, pids: [{ pid: 2, start: 's2' }, { pid: 3, start: 's3' }] },
    ])
  })

  it('does nothing when all is as it should be', () => {
    const there = processes.map((process) => ({ ...process, group: owned.has(process.pid) ? `pr-review-cpu-${owned.get(process.pid)?.toLowerCase()}.scope` : 'herdr.service' }))
    expect(rules.groupPlan(there, owned, { 'ANCR-1': 'high' }, { 'ANCR-1': 1000, 'ANCR-2': 100 }, CPU_WEIGHTS)).toEqual([])
    expect(rules.groupPlan(processes, owned, {}, {}, CPU_WEIGHTS)).toEqual([])
  })

  it('moves only what is not in its group yet', () => {
    const [step] = rules.groupPlan([claude(1, 0, { group: 'pr-review-cpu-ancr-1.scope' }), one(4, 1)], new Map([[1, 'ANCR-1'], [4, 'ANCR-1']]), { 'ANCR-1': 'low' }, { 'ANCR-1': 10 }, CPU_WEIGHTS)
    expect(step).toMatchObject({ exists: true, change: false, pids: [{ pid: 4, start: 's4' }] })
  })

  it('gives a project that is normal again 100, moves nothing for it, and also when the app forgot the project', () => {
    expect(rules.groupPlan(processes, new Map(), {}, { 'ANCR-1': 1000, 'ANCR-7': 10, 'ANCR-8': 100 }, CPU_WEIGHTS)).toEqual([
      { ticket: 'ANCR-1', unit: 'pr-review-cpu-ancr-1.scope', exists: true, weight: 100, change: true, pids: [] },
      { ticket: 'ANCR-7', unit: 'pr-review-cpu-ancr-7.scope', exists: true, weight: 100, change: true, pids: [] },
    ])
  })
})

describe('slow processes on a Mac', () => {
  const owned = new Map([[1, 'ANCR-1'], [2, 'ANCR-1'], [3, 'ANCR-2']])

  it('slows only what belongs to a low project', () => {
    expect(rules.slowPlan([claude(1, 0), one(2, 1), claude(3, 0), one(4, 0)], owned, { 'ANCR-1': 'low', 'ANCR-2': 'high' }, []).slow.map((process) => process.pid)).toEqual([1, 2])
  })

  it('leaves alone what was slow already for another reason, now and later', () => {
    const processes = [claude(1, 0, { slow: true })]
    expect(rules.slowPlan(processes, owned, { 'ANCR-1': 'low' }, [])).toEqual({ slow: [], free: [], keep: [] })
    expect(rules.slowPlan(processes, owned, {}, [])).toEqual({ slow: [], free: [], keep: [] })
  })

  it('frees what it slowed, and what started slow because of that', () => {
    const processes = [claude(1, 0, { slow: true }), one(2, 1, { slow: true })]
    expect(rules.slowPlan(processes, owned, {}, [{ pid: 1, start: 's1' }]).free.map((process) => process.pid)).toEqual([1, 2])
    expect(rules.slowPlan(processes, owned, { 'ANCR-1': 'low' }, [{ pid: 1, start: 's1' }])).toEqual({ slow: [{ pid: 2, start: 's2' }], free: [], keep: [{ pid: 1, start: 's1' }] })
  })

  it('forgets a process that ended, also when another one has its number now', () => {
    expect(rules.slowPlan([one(1, 0, { start: 'later' })], new Map(), {}, [{ pid: 1, start: 's1' }, { pid: 50, start: 's50' }])).toEqual({ slow: [], free: [], keep: [] })
  })
})
