import { describe, expect, it } from 'vitest'
import { type ClaudeProcess, type KnownSession, matchSessions, sessionLine, sessionsSummary, withSheets } from './machineSessions'

const live = (over: Partial<ClaudeProcess>): ClaudeProcess => ({ pid: 1, sessionId: null, cwd: null, branch: null, state: 'unknown', upSeconds: null, lastAt: null, cpu: null, ...over })
const known = (over: Partial<KnownSession>): KnownSession => ({ what: 'Claude on the pull request', title: '#7 Fix it', ticket: null, href: '?pr=acme%2Fapp%237', ids: [], folders: [], machine: null, ...over })
const ID = '9a26c320-337f-404b-a097-0a2d80325f9b'
const OTHER = '11111111-2222-4333-8444-555555555555'
const REPOS = ['acme/app']

describe('which app record a Claude session on a machine belongs to', () => {
  it('matches on the session id first, whatever folder it runs in', () => {
    const [row] = matchSessions([live({ sessionId: ID, cwd: '/home/m/elsewhere' })], [known({ ids: [ID] })], 'dev-vm', REPOS)
    expect(row.app).toEqual({ what: 'Claude on the pull request', title: '#7 Fix it', ticket: null, href: '?pr=acme%2Fapp%237' })
  })

  it('takes the first record that names the id, so a run on a PR wins over the PR session it resumes', () => {
    const run = known({ what: 'Working through your review', ids: [ID] })
    expect(matchSessions([live({ sessionId: ID })], [run, known({ ids: [ID] })], 'dev-vm', REPOS)[0].app?.what).toBe('Working through your review')
  })

  it('then matches on the folder, on the same machine only', () => {
    const work = known({ what: 'Lead', title: 'Bulk access', href: '?work=w-abc123', folders: ['/home/m/mono-wt/bulk'], machine: 'dev-vm' })
    const rows = matchSessions([live({ pid: 1, cwd: '/home/m/mono-wt/bulk/go' }), live({ pid: 2, cwd: '/home/m/mono-wt/bulk2' })], [work], 'dev-vm', REPOS)
    expect(rows.map((row) => row.app?.what ?? null)).toEqual(['Lead', null])
    expect(matchSessions([live({ cwd: '/home/m/mono-wt/bulk' })], [work], 'homebox', REPOS)[0].app).toBeNull()
  })

  it('reads a folder given from the home folder on every machine', () => {
    const slice = known({ what: 'Slice S2', folders: ['~/pr-review-work/sessions/ancr-1-s2'], machine: 'homebox' })
    expect(matchSessions([live({ cwd: '/home/matan/pr-review-work/sessions/ancr-1-s2' })], [slice], 'homebox', REPOS)[0].app?.what).toBe('Slice S2')
    expect(matchSessions([live({ cwd: '/Users/m/pr-review-work/sessions/ancr-1-s2/src' })], [slice], 'homebox', REPOS)[0].app?.what).toBe('Slice S2')
    expect(matchSessions([live({ cwd: '/Users/m/pr-review-work/sessions/ancr-1-s20' })], [slice], 'homebox', REPOS)[0].app?.what).toBe('Claude builds')
  })

  it('prefers the deepest folder that holds the session', () => {
    const outer = known({ what: 'Lead', folders: ['/h/pr-review-work/w-abc123'] })
    const inner = known({ what: 'Slice S1', folders: ['/h/pr-review-work/w-abc123/s1'] })
    expect(matchSessions([live({ cwd: '/h/pr-review-work/w-abc123/s1/go' })], [outer, inner], 'dev-vm', REPOS)[0].app?.what).toBe('Slice S1')
  })

  it('knows the folders the app makes even without a record', () => {
    const rows = matchSessions(
      [live({ pid: 1, cwd: '/home/m/pr-review-worktrees/app-42' }), live({ pid: 2, cwd: '/home/m/pr-review-work/sessions/ancr-9369-v3' }), live({ pid: 3, cwd: '/home/m/pr-review-work/w-q1w2e3r4' }), live({ pid: 4, cwd: '/home/m/pr-review-worktrees/other-42' })],
      [],
      'dev-vm',
      REPOS,
    )
    expect(rows.map((row) => row.app)).toEqual([
      { what: 'Claude on the pull request', title: '#42', ticket: null, href: '?pr=acme%2Fapp%2342' },
      { what: 'Claude builds', title: 'ancr-9369-v3', ticket: 'ANCR-9369', href: '?project=ANCR-9369' },
      { what: 'Claude at work', title: 'w-q1w2e3r4', ticket: null, href: '?work=w-q1w2e3r4' },
      null,
    ])
  })

  it('leaves a session it does not know outside the app', () => {
    const [row] = matchSessions([live({ sessionId: OTHER, cwd: '/home/m/notes', branch: 'main', state: 'idle' })], [known({ ids: [ID], folders: ['/home/m/mono-wt/x'] })], 'dev-vm', REPOS)
    expect(row).toMatchObject({ app: null, folder: '/home/m/notes', branch: 'main', state: 'idle', sessionId: OTHER })
  })

  it('lists app sessions first, running before idle, then the ones outside the app', () => {
    const records = [known({ what: 'A', ids: [ID] }), known({ what: 'B', ids: [OTHER] })]
    const rows = matchSessions(
      [live({ pid: 1, cwd: '/x', state: 'running' }), live({ pid: 2, sessionId: ID, state: 'idle', lastAt: '2026-12-18T08:00:00Z' }), live({ pid: 3, sessionId: OTHER, state: 'running' }), live({ pid: 4, cwd: '/y', state: 'idle' })],
      records,
      'dev-vm',
      REPOS,
    )
    expect(rows.map((row) => row.pid)).toEqual([3, 2, 1, 4])
  })

  it('puts the latest activity first among sessions in the same state', () => {
    const rows = matchSessions(
      [live({ pid: 1, state: 'idle', lastAt: '2026-12-18T08:00:00Z' }), live({ pid: 2, state: 'idle', lastAt: '2026-12-18T09:00:00Z' }), live({ pid: 3, state: 'idle', lastAt: null })],
      [],
      'dev-vm',
      REPOS,
    )
    expect(rows.map((row) => row.pid)).toEqual([2, 1, 3])
  })
})

describe('the line of one session', () => {
  const now = Date.parse('2026-12-18T10:00:00Z')
  const app = { what: 'Claude on the pull request', title: '#7 Fix it', ticket: null, href: '?pr=acme%2Fapp%237' }

  it('says what an app session is, its short id, folder, branch, state and age', () => {
    const line = sessionLine({ pid: 5, sessionId: ID, folder: '/home/matan/pr-review-worktrees/app-7', branch: 'fix-it', state: 'running', upSeconds: 2 * 3600 + 60, lastAt: null, cpu: 3.4, app }, now)
    expect(line).toEqual({ title: 'Claude on the pull request: #7 Fix it', name: null, outside: false, detail: 'Running · open for 2 h 1 min · CPU 3% · 9a26c320 · ~/pr-review-worktrees/app-7 · fix-it', href: '?pr=acme%2Fapp%237', own: null })
  })

  it('names the project of an app session by the name it is known by', () => {
    const line = sessionLine({ pid: 5, sessionId: null, folder: null, branch: null, state: 'unknown', upSeconds: null, lastAt: null, cpu: null, app: { what: 'Claude builds', title: 'ancr-1-s1', ticket: 'ANCR-1', href: '?project=ANCR-1' } }, now, () => 'Bulk access')
    expect(line.title).toBe('Claude builds: Bulk access › ancr-1-s1')
  })

  it('shows a session outside the app plainly, with its folder, and no link', () => {
    const line = sessionLine({ pid: 5, sessionId: null, folder: '/Users/matan/Desktop/notes', branch: null, state: 'idle', upSeconds: 3 * 86400, lastAt: '2026-12-18T09:30:00Z', cpu: 0, app: null }, now)
    expect(line).toEqual({ title: 'Not started by this app', name: null, outside: true, detail: 'Idle for 30 min · open for 3 days · ~/Desktop/notes', href: null, own: null })
  })

  it('says the folder is unknown when the machine could not tell', () => {
    expect(sessionLine({ pid: 5, sessionId: null, folder: null, branch: null, state: 'unknown', upSeconds: 40, lastAt: null, cpu: null, app: null }, now).detail).toBe('open for 40 s · folder unknown')
  })
})

describe('the name of a session, and going on with it here', () => {
  const now = Date.parse('2026-12-18T10:00:00Z')
  const base = { pid: 5, sessionId: ID, folder: "/Users/m/it's here", branch: null, state: 'idle' as const, upSeconds: null, lastAt: null, cpu: null }

  it('titles a session outside the app by the name you gave it', () => {
    expect(sessionLine({ ...base, name: 'Vault cleanup', app: null }, now)).toMatchObject({ title: 'Vault cleanup', name: null, outside: true })
  })

  it('keeps the title of an app session and shows its name beside it', () => {
    expect(sessionLine({ ...base, name: 'my slice', app: { what: 'Lead', title: 'Bulk', ticket: null, href: '?work=w-1' } }, now)).toMatchObject({ title: 'Lead: Bulk', name: 'my slice', outside: false })
  })

  it('can go on here only when it has no page or sheet of its own, and its folder and id are known', () => {
    expect(sessionLine({ ...base, app: null }, now).own).toEqual({ session: ID, folder: "/Users/m/it's here" })
    expect(sessionLine({ ...base, app: null, sheet: 'herdr:dev-vm:x' }, now).own).toBeNull()
    expect(sessionLine({ ...base, folder: null, app: null }, now).own).toBeNull()
    expect(sessionLine({ ...base, sessionId: null, app: null }, now).own).toBeNull()
  })

  it('gets its sheet only when its folder names one conversation on both sides', () => {
    const row = { ...base, folder: '/w/a', app: null }
    const terminal = { machine: 'dev-vm', name: 'ab-1-s1', folder: '/w/a' }
    expect(withSheets([row], 'dev-vm', [terminal])[0].sheet).toBe('herdr:dev-vm:ab-1-s1')
    expect(withSheets([row], 'homebox', [terminal])[0].sheet).toBeUndefined()
    expect(withSheets([row, { ...row, pid: 6 }], 'dev-vm', [terminal])[0].sheet).toBeUndefined()
    expect(withSheets([row], 'dev-vm', [terminal, { ...terminal, name: 'other' }])[0].sheet).toBeUndefined()
  })
})

describe('the summary on the toggle', () => {
  it('counts the sessions the app knows', () => {
    const row = (app: boolean) => ({ pid: 1, sessionId: null, folder: null, branch: null, state: 'idle' as const, upSeconds: null, lastAt: null, cpu: null, app: app ? { what: 'x', title: 'y', ticket: null, href: '?' } : null })
    expect(sessionsSummary([row(true), row(false), row(true)])).toBe('3 Claude conversations, 2 from the app')
    expect(sessionsSummary([row(false)])).toBe('1 Claude conversation, none from the app')
    expect(sessionsSummary([row(true)])).toBe('1 Claude conversation, from the app')
  })
})
