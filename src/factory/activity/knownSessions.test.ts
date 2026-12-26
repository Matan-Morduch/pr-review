import { describe, expect, it } from 'vitest'
import { knownSessions, type SessionSources } from './knownSessions'
import { matchSessions } from './machineSessions'

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const empty: SessionSources = { runs: [], work: [], teamMachine: null, jobs: [], leads: {}, prs: [], workRepo: 'anchor-g/mono' }
const item = { id: 'w-abc123', kind: 'ticket' as const, title: 'Bulk access', ticket: 'ANCR-1', machine: 'homebox', sessionId: id(1), previousSessions: [id(2)], teamSessionId: id(3), worktree: '/home/matan/pr-review-work/w-abc123', sessions: [], slices: [], buildMarks: {} }
const pr = { repo: 'anchor-g/mono', number: 7, sessionId: id(10), worktree: '/home/matan/pr-review-worktrees/mono-7', machine: 'dev-vm', title: 'Add bulk access', ticket: 'ANCR-1' }

const first = (sources: Partial<SessionSources>, sessionId: string | null, cwd: string | null = null, machine = 'dev-vm') => matchSessions([{ pid: 1, sessionId, cwd, branch: null, state: 'idle', upSeconds: null, lastAt: null, cpu: null }], knownSessions({ ...empty, ...sources }), machine, ['anchor-g/mono'])[0].app

describe('the sessions the app knows, from its records', () => {
  it('names a PR session by its PR and project, on its own folder too', () => {
    expect(first({ prs: [pr] }, id(10))).toEqual({ what: 'Claude on the pull request', title: '#7 Add bulk access', ticket: 'ANCR-1', href: '?pr=anchor-g%2Fmono%237' })
    expect(first({ prs: [pr] }, null, '/home/matan/pr-review-worktrees/mono-7/go')?.what).toBe('Claude on the pull request')
  })

  it('does not claim a folder two PR sessions share, such as the main clone', () => {
    const shared = [{ ...pr, worktree: '/home/matan/mono' }, { ...pr, number: 8, sessionId: id(11), worktree: '/home/matan/mono' }]
    expect(first({ prs: shared }, null, '/home/matan/mono')).toBeNull()
    expect(first({ prs: shared }, id(11), '/home/matan/mono')?.title).toBe('#8 Add bulk access')
  })

  it('names the lead of a split feature, its old sessions and its design reader', () => {
    const split = { ...item, slices: [{ id: 'S1', title: 'Schema' }] }
    expect(first({ work: [split] }, id(1))).toEqual({ what: 'Claude on the project', title: 'Bulk access', ticket: 'ANCR-1', href: '?work=w-abc123' })
    expect(first({ work: [split] }, id(2))?.what).toBe('Claude on the project')
    expect(first({ work: [split], teamMachine: 'anchor-mac' }, id(3))?.what).toBe('Claude reads the design')
    expect(first({ work: [split] }, null, '/home/matan/pr-review-work/w-abc123/go', 'homebox')?.what).toBe('Claude on the project')
  })

  it('names each kind of work item', () => {
    expect([item, { ...item, kind: 'idea' as const }, { ...item, kind: 'alert' as const }, { ...item, kind: 'task' as const }].map((one) => first({ work: [one] }, id(1))?.what)).toEqual(['Feature', 'Idea', 'Alert', 'Task'])
  })

  it('finds a slice by its build session, and goes to its PR once it has one', () => {
    const sessions = [{ name: 'ancr-1-s1', machine: 'homebox', branch: 'b1', at: '2026-12-01T00:00:00Z' }, { name: 'ancr-1-s2', machine: 'homebox', branch: 'b2', at: '2026-12-01T00:00:00Z' }, { name: 'ancr-1-try', machine: 'homebox', branch: 'b3', at: '2026-12-01T00:00:00Z' }]
    const build = { ...item, sessions, slices: [{ id: 'S1', title: 'Schema' }, { id: 'S2', title: 'Endpoint' }], buildMarks: { S1: { pr: 9 } } }
    const at = (name: string) => first({ work: [build] }, null, `/home/matan/pr-review-work/sessions/${name}`, 'homebox')
    expect(at('ancr-1-s1')).toEqual({ what: 'Part 1', title: 'Schema', ticket: 'ANCR-1', href: '?pr=anchor-g%2Fmono%239' })
    expect(at('ancr-1-s2')).toEqual({ what: 'Part 2', title: 'Endpoint', ticket: 'ANCR-1', href: '?work=w-abc123' })
    expect(at('ancr-1-try')).toEqual({ what: 'Claude builds', title: 'ancr-1-try', ticket: 'ANCR-1', href: '?work=w-abc123' })
    expect(first({ work: [build] }, null, '/home/matan/pr-review-worktrees/ancr-1-s2', 'homebox')?.what).toBe('Part 2')
  })

  it('names a job, an orchestrator and a run by their session ids, a run first', () => {
    expect(first({ jobs: [{ id: 'j0', kind: 'fix', ticket: 'ANCR-5', sessionId: id(20) }] }, id(20))).toEqual({ what: 'Fix in a draft pull request', title: '', ticket: 'ANCR-5', href: '?project=ANCR-5' })
    expect(first({ leads: { 'ANCR-6': { sessionId: id(21) } } }, id(21))).toEqual({ what: 'Claude on the project', title: '', ticket: 'ANCR-6', href: '?project=ANCR-6' })
    const run = { key: 'anchor-g/mono#7', kind: 'review', sessionId: id(10) }
    expect(first({ prs: [pr], runs: [run] }, id(10))).toEqual({ what: 'Working through your review', title: '#7 Add bulk access', ticket: 'ANCR-1', href: '?pr=anchor-g%2Fmono%237&tab=console' })
    expect(first({ runs: [{ key: 'work:w-abc123', kind: 'work:plan', sessionId: id(1) }], work: [item] }, id(1))?.title).toBe('Bulk access')
  })

  it('names a job running now by its job, and a run on a PR the run list does not name by its PR', () => {
    const jobs = [{ id: 'j1', kind: 'devtest', ticket: 'ANCR-5', sessionId: null }]
    expect(first({ jobs, runs: [{ key: 'job:j1', kind: 'job:devtest', sessionId: id(30) }] }, id(30))).toEqual({ what: 'Test on demo', title: '', ticket: 'ANCR-5', href: '?project=ANCR-5' })
    expect(first({ prs: [pr], runs: [{ key: 'pre-review:anchor-g/mono#7', kind: 'pre-review', sessionId: id(31) }] }, id(31))).toEqual({ what: 'Claude’s first check', title: '#7 Add bulk access', ticket: 'ANCR-1', href: '?pr=anchor-g%2Fmono%237' })
  })
})
