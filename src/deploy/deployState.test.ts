import { describe, expect, it } from 'vitest'
import type { PendingCommit } from './changelog'
import { afterDeployed, afterRemote, deployedAt, deployRequestFrom, leftAsItWas, wouldFail, chipForPr, chipForProject, OLD_DEPLOY_SETTINGS, deployCount, readDeployStore, sameList, settingsFrom, sinceText, type DeployStore, withYours, yoursOf, type YoursProject } from './deployState'

const REPO = 'anchor-g/mono'
const commit = (sha: string, pr: number | null, tickets: string[] = []): PendingCommit => ({ sha, email: 'x@y.z', author: 'x', title: `title of ${sha}`, tickets, pr })
const projects: YoursProject[] = [
  { ticket: 'ANCR-9722', title: 'Client contacts', tickets: [{ id: 'ANCR-9730' }], prs: [{ repo: REPO, number: 15434 }] },
  { ticket: 'ANCR-100', title: 'Other repo work', tickets: [], prs: [{ repo: 'anchor-g/playwright-e2e', number: 15497 }] },
]
const empty = (): DeployStore => readDeployStore(null)
const AT = '2026-12-19T10:00:00.000Z'

describe('which waiting commits are yours', () => {
  it('a commit of one of your PRs links to that PR', () => {
    expect(yoursOf(commit('a', 15434), projects, REPO)).toEqual({ project: 'ANCR-9722', name: 'Client contacts', pr: 15434, href: '?pr=anchor-g%2Fmono%2315434' })
  })

  it('a commit naming your project or one of its tickets links to the project', () => {
    expect(yoursOf(commit('a', 1, ['ANCR-9730']), projects, REPO)).toEqual({ project: 'ANCR-9722', name: 'Client contacts', pr: null, href: '?item=feature%3AANCR-9722' })
    expect(yoursOf(commit('a', null, ['ANCR-9722']), projects, REPO)?.project).toBe('ANCR-9722')
  })

  it('a PR number of another repository is not yours, nor a ticket nobody tracks', () => {
    expect(yoursOf(commit('a', 15497, ['ANCR-5']), projects, REPO)).toBeNull()
  })

  it('puts yours first and keeps the order of the changelog otherwise', () => {
    const shown = withYours([commit('a', 1), commit('b', 15434), commit('c', 2), commit('d', null, ['ANCR-9730'])], projects, REPO)
    expect(shown.map((entry) => entry.sha)).toEqual(['b', 'd', 'a', 'c'])
    expect(shown[2].yours).toBeNull()
  })
})

describe('the stored deploy state', () => {
  it('is not set up in a new copy', () => {
    expect(readDeployStore(null).settings).toBeNull()
    expect(readDeployStore({}).settings).toBeNull()
  })

  it('keeps the setup saved before, and the MacBook for a file from before settings were saved', () => {
    expect(readDeployStore({ settings: { machine: 'dev-vm', path: '/home/me/anchor-deployment' } }).settings).toEqual({ machine: 'dev-vm', path: '/home/me/anchor-deployment' })
    expect(readDeployStore({ last: { at: '2026-12-20T10:00:00Z', outcome: 'nothing' } }).settings).toEqual(OLD_DEPLOY_SETTINGS)
    expect(OLD_DEPLOY_SETTINGS).toEqual({ machine: 'MacBook', path: '/Users/matanmorduch/Desktop/Projects/Anchor/anchor-deployment' })
  })

  it('reads a broken file instead of failing', () => {
    const read = readDeployStore({ settings: { machine: 3 }, list: 'x', deploys: [{ id: 1 }], watched: [{}] })
    expect(read.settings).toEqual(OLD_DEPLOY_SETTINGS)
    expect(read.list).toBeNull()
    expect(read.deploys).toEqual([])
    expect(read.watched).toEqual([])
    expect(readDeployStore({ settings: { machine: 3 } }).settings).toBeNull()
  })

  it('accepts a machine name and an absolute path, and nothing a shell could misread', () => {
    expect(settingsFrom({ machine: ' Mac mini ', path: '/Users/me/anchor-deployment/' })).toEqual({ machine: 'Mac mini', path: '/Users/me/anchor-deployment' })
    expect(settingsFrom({ machine: '', path: '/x' })).toEqual({ problem: 'Give the name of a machine from Settings › Connections' })
    expect(settingsFrom({ machine: 'MacBook', path: 'relative/path' })).toEqual({ problem: 'Type the whole path of the folder, like /Users/you/anchor-deployment' })
    expect(settingsFrom({ machine: 'MacBook', path: '/a/../b' })).toEqual({ problem: 'Type the whole path of the folder, like /Users/you/anchor-deployment' })
    expect(settingsFrom({ machine: 'MacBook', path: '/a/$(rm)' })).toEqual({ problem: 'Type the whole path of the folder, like /Users/you/anchor-deployment' })
  })
})

describe('after a dry run', () => {
  const pending = (commits: PendingCommit[]) => ({ kind: 'pending' as const, commits })

  it('keeps the list with its time, and watches the commits that are yours', () => {
    const store = afterRemote(empty(), { at: AT, by: 'app', force: false, dry: pending([commit('a', 15434), commit('b', 7)]), problem: null, freeze: false, checks: {}, projects, repo: REPO })
    expect(store.list).toEqual({ at: AT, force: false, outcome: 'pending', commits: [commit('a', 15434), commit('b', 7)] })
    expect(store.last).toEqual({ at: AT, by: 'app', outcome: 'pending', reason: null })
    expect(store.freeze).toEqual({ on: false, at: AT })
    expect(store.watched.map((entry) => entry.sha)).toEqual(['a'])
    expect(deployCount(store)).toBe(2)
  })

  it('a --force dry run is kept beside the list and is not the waiting count', () => {
    const store = afterRemote(empty(), { at: AT, by: 'you', force: true, dry: pending([commit('a', 1)]), problem: null, freeze: false, checks: {}, projects, repo: REPO })
    expect(store.list).toBeNull()
    expect(store.forceList?.commits).toHaveLength(1)
    expect(deployCount(store)).toBe(0)
  })

  it('a failure keeps the last list and says why', () => {
    const before = afterRemote(empty(), { at: AT, by: 'app', force: false, dry: pending([commit('a', 1)]), problem: null, freeze: false, checks: {}, projects, repo: REPO })
    const after = afterRemote(before, { at: '2026-12-19T10:15:00.000Z', by: 'app', force: false, dry: null, problem: 'The checkout has uncommitted changes', freeze: null, checks: {}, projects, repo: REPO })
    expect(after.list).toEqual(before.list)
    expect(after.last).toEqual({ at: '2026-12-19T10:15:00.000Z', by: 'app', outcome: 'failed', reason: 'The checkout has uncommitted changes' })
    expect(after.freeze).toEqual(before.freeze)
  })

  it('a freeze turns the banner on and keeps the list it had', () => {
    const before = afterRemote(empty(), { at: AT, by: 'app', force: false, dry: pending([commit('a', 1)]), problem: null, freeze: false, checks: {}, projects, repo: REPO })
    const after = afterRemote(before, { at: '2026-12-19T11:00:00.000Z', by: 'app', force: false, dry: { kind: 'frozen' }, problem: null, freeze: true, checks: {}, projects, repo: REPO })
    expect(after.freeze).toEqual({ on: true, at: '2026-12-19T11:00:00.000Z' })
    expect(after.list).toEqual(before.list)
    expect(after.last?.outcome).toBe('frozen')
  })

  it('nothing to deploy empties the list', () => {
    const store = afterRemote(empty(), { at: AT, by: 'app', force: false, dry: { kind: 'nothing' }, problem: null, freeze: false, checks: {}, projects, repo: REPO })
    expect(store.list).toEqual({ at: AT, force: false, outcome: 'nothing', commits: [] })
    expect(deployCount(store)).toBe(0)
  })

  it('a watched commit is in production only when the machine proved it, with the time of that deploy', () => {
    const before = afterRemote(empty(), { at: AT, by: 'app', force: false, dry: pending([commit('a', 15434), commit('c', null, ['ANCR-9722'])]), problem: null, freeze: false, checks: {}, projects, repo: REPO })
    const later = '2026-12-19T12:00:00.000Z'
    const after = afterRemote(before, { at: later, by: 'app', force: false, dry: { kind: 'nothing' }, problem: null, freeze: false, checks: { a: { inProd: true, since: '2026-12-19T11:40:00+02:00' }, c: { inProd: null, since: null } }, projects, repo: REPO })
    expect(after.shipped).toEqual([{ sha: 'a', pr: 15434, tickets: [], title: 'title of a', since: '2026-12-19T11:40:00+02:00', seenAt: later }])
    expect(after.watched.map((entry) => entry.sha)).toEqual(['c'])
  })

  it('forgets a watched commit after two weeks out of the list, and a shipped one after two weeks', () => {
    const old = '2026-12-01T10:00:00.000Z'
    const store: DeployStore = { ...empty(), watched: [{ sha: 'w', pr: 1, tickets: [], title: 't', since: old }], shipped: [{ sha: 's', pr: 2, tickets: [], title: 't', since: old, seenAt: old }] }
    const after = afterRemote(store, { at: AT, by: 'app', force: false, dry: { kind: 'nothing' }, problem: null, freeze: false, checks: {}, projects, repo: REPO })
    expect(after.watched).toEqual([])
    expect(after.shipped).toEqual([])
  })
})

describe('the list you confirmed is the list that deploys', () => {
  it('holds the same commits, whatever order the page showed them in', () => {
    expect(sameList([commit('a', 1), commit('b', 2)], ['a', 'b'])).toBe(true)
    expect(sameList([commit('a', 1), commit('b', 2)], ['b', 'a'])).toBe(true)
    expect(sameList([commit('a', 1), commit('b', 2)], ['a'])).toBe(false)
    expect(sameList([commit('a', 1), commit('b', 2)], ['a', 'a'])).toBe(false)
    expect(sameList([commit('a', 1), commit('b', 2)], ['a', 'c'])).toBe(false)
  })
})

describe('the chip on a project or PR page', () => {
  const now = new Date(2026, 11, 19, 15, 0)
  const view = {
    pending: withYours([commit('a', 15434), commit('b', 7, ['ANCR-9730'])], projects, REPO),
    shipped: [{ sha: 's', pr: 15000, tickets: ['ANCR-9722'], title: 't', since: new Date(2026, 11, 19, 9, 5).toISOString(), seenAt: AT, yours: { project: 'ANCR-9722', name: 'Client contacts', pr: 15000, href: '' } }],
  }

  it('a PR waiting in the list says so', () => {
    expect(chipForPr(view, REPO, 15434, now)).toEqual({ kind: 'waiting', text: 'Not in production yet' })
    expect(chipForPr(view, REPO, 7, now)).toEqual({ kind: 'waiting', text: 'Not in production yet' })
  })

  it('a PR proved in production says since when', () => {
    expect(chipForPr(view, REPO, 15000, now)).toEqual({ kind: 'shipped', text: 'In production since 09:05' })
  })

  it('a PR of another repository, or one in neither list, has no chip', () => {
    expect(chipForPr(view, 'anchor-g/playwright-e2e', 15434, now)).toBeNull()
    expect(chipForPr(view, REPO, 99, now)).toBeNull()
  })

  it('a project waits while any of its commits waits, and counts them', () => {
    expect(chipForProject(view, 'ANCR-9722', now)).toEqual({ kind: 'waiting', text: 'Not in production yet · 2 commits' })
  })

  it('a project with nothing waiting shows its last deploy of the last three days', () => {
    const shippedOnly = { pending: [], shipped: view.shipped }
    expect(chipForProject(shippedOnly, 'ANCR-9722', now)).toEqual({ kind: 'shipped', text: 'In production since 09:05' })
    expect(chipForProject(shippedOnly, 'ANCR-9722', new Date(2026, 11, 23, 15, 0))).toBeNull()
  })

  it('without a known time it says only that it is in production', () => {
    expect(chipForPr({ pending: [], shipped: [{ ...view.shipped[0], since: null }] }, REPO, 15000, now)).toEqual({ kind: 'shipped', text: 'In production' })
  })
})

describe('sinceText', () => {
  it('is the time today, and the day before that', () => {
    const now = new Date(2026, 11, 19, 15, 0)
    expect(sinceText(new Date(2026, 11, 19, 8, 7).toISOString(), now)).toBe('08:07')
    expect(sinceText(new Date(2026, 11, 17, 23, 30).toISOString(), now)).toBe('Dec 17, 23:30')
  })
})

describe('after a deploy from the app', () => {
  it('the list is empty, the --force list is gone, and your deployed commits are proved by the machine', () => {
    const before: DeployStore = { ...readDeployStore(null), list: { at: AT, force: false, outcome: 'pending', commits: [commit('a', 15434), commit('b', 7)] }, forceList: { at: AT, force: true, outcome: 'pending', commits: [] } }
    const end = '2026-12-19T13:00:00.000Z'
    const after = afterDeployed(before, { at: end, commits: [commit('a', 15434), commit('b', 7)], checks: { a: { inProd: true, since: '2026-12-19T14:59:00+02:00' } }, projects, repo: REPO })
    expect(after.list).toEqual({ at: end, force: false, outcome: 'nothing', commits: [] })
    expect(after.forceList).toBeNull()
    expect(after.shipped).toEqual([{ sha: 'a', pr: 15434, tickets: [], title: 'title of a', since: '2026-12-19T14:59:00+02:00', seenAt: end }])
    expect(after.watched).toEqual([])
  })

  it('a commit of yours the machine could not prove stays watched', () => {
    const after = afterDeployed(readDeployStore(null), { at: AT, commits: [commit('a', 15434)], checks: {}, projects, repo: REPO })
    expect(after.watched.map((entry) => entry.sha)).toEqual(['a'])
    expect(after.shipped).toEqual([])
  })
})

describe('a deploy request', () => {
  const ok = { confirm: 'deploy', message: '  deploy anchor to production ', force: false, commits: ['abcdef123456'] }

  it('needs the word deploy typed, and the commits you saw', () => {
    expect(deployRequestFrom(ok)).toEqual({ message: 'deploy anchor to production', force: false, commits: ['abcdef123456'] })
    expect(deployRequestFrom({ ...ok, confirm: 'Deploy ' })).toEqual({ problem: 'Type the word deploy to confirm' })
    expect(deployRequestFrom({ ...ok, commits: [] })).toEqual({ problem: 'There is no list of commits to deploy. Press Refresh first.' })
    expect(deployRequestFrom({ ...ok, commits: ['nope'] })).toEqual({ problem: 'There is no list of commits to deploy. Press Refresh first.' })
  })

  it('takes the usual message when none is given, and refuses one lifecycle could read as an option', () => {
    expect(deployRequestFrom({ ...ok, message: '' })).toMatchObject({ message: 'deploy anchor to production' })
    expect(deployRequestFrom({ ...ok, message: '--force' })).toEqual({ problem: 'The message cannot start with - and must fit on one line' })
    expect(deployRequestFrom({ ...ok, message: 'two\nlines' })).toEqual({ problem: 'The message cannot start with - and must fit on one line' })
  })

  it('--force only when it is exactly true', () => {
    expect(deployRequestFrom({ ...ok, force: 'true' })).toMatchObject({ force: false })
    expect(deployRequestFrom({ ...ok, force: true })).toMatchObject({ force: true })
  })
})

describe('whether a deploy would get past lifecycle', () => {
  const dry = { kind: 'nothing' as const }
  it('each dry run keeps what the machine said, with its time; a run that could not ask keeps the last answer', () => {
    const notReady = afterRemote(empty(), { at: AT, by: 'app', force: false, dry, problem: null, freeze: false, checks: {}, projects, repo: REPO, ready: { ok: false, reason: 'gh auth status fails' } })
    expect(notReady.ready).toEqual({ at: AT, ok: false, reason: 'gh auth status fails' })
    const unknown = afterRemote(notReady, { at: '2026-12-19T10:15:00.000Z', by: 'app', force: false, dry: null, problem: 'Another dry run or deploy is running on this machine.', freeze: null, checks: {}, projects, repo: REPO })
    expect(unknown.ready).toEqual(notReady.ready)
    const ready = afterRemote(unknown, { at: '2026-12-19T10:30:00.000Z', by: 'app', force: true, dry, problem: null, freeze: false, checks: {}, projects, repo: REPO, ready: { ok: true, reason: null } })
    expect(ready.ready).toEqual({ at: '2026-12-19T10:30:00.000Z', ok: true, reason: null })
  })

  it('a deploy is refused with the reason only while the last answer was not ready', () => {
    expect(wouldFail({ ready: { at: AT, ok: false, reason: 'gh auth status fails' } })).toBe('Deploy would fail: gh auth status fails')
    expect(wouldFail({ ready: { at: AT, ok: true, reason: null } })).toBeNull()
    expect(wouldFail({ ready: null })).toBeNull()
  })

  it('reads the stored answer, and nothing for a broken one', () => {
    expect(readDeployStore({ ready: { at: AT, ok: false, reason: 'x' } }).ready).toEqual({ at: AT, ok: false, reason: 'x' })
    expect(readDeployStore({ ready: { at: AT, ok: 'yes' } }).ready).toBeNull()
  })
})

describe('a deploy that did not deploy', () => {
  const state = (head: string, upstream: string) => ({ branch: 'production', changed: [], head, upstream })
  it('left everything as it was when it made no commit and pushed nothing', () => {
    expect(leftAsItWas({ before: state('a', 'a'), fetched: 'a', after: state('a', 'a') })).toBe(true)
  })

  it('not when it committed, pushed, or the machine could not tell', () => {
    expect(leftAsItWas({ before: state('a', 'a'), fetched: 'a', after: state('b', 'a') })).toBe(false)
    expect(leftAsItWas({ before: state('a', 'a'), fetched: 'a', after: state('b', 'b') })).toBe(false)
    expect(leftAsItWas({ before: state('a', 'a'), fetched: null, after: state('a', 'a') })).toBe(false)
    expect(leftAsItWas({ before: state('a', 'a'), fetched: 'a', after: { ...state('a', 'a'), changed: ['values.yaml'] } })).toBe(false)
    expect(leftAsItWas({})).toBe(false)
  })

  it('a stored deploy says whether nothing was deployed, and an old one does not claim it', () => {
    const record = { id: 'd', startedAt: AT, result: 'failed', untouched: true }
    expect(readDeployStore({ deploys: [record] }).deploys[0].untouched).toBe(true)
    expect(readDeployStore({ deploys: [{ ...record, untouched: undefined }] }).deploys[0].untouched).toBe(false)
  })
})

describe('since when a deploy is in production', () => {
  const record = { commits: [commit('a', 15434), commit('b', 2)] }
  const shipped = (sha: string, since: string | null) => ({ sha, pr: null, tickets: [], title: '', since, seenAt: AT })

  it('is the same time as on the project, once the machine proved it', () => {
    expect(deployedAt(record, [shipped('z', '2026-12-01T10:00:00.000Z'), shipped('a', '2026-12-19T09:58:00.000Z')])).toBe('2026-12-19T09:58:00.000Z')
  })

  it('is not said while nothing of it is proved', () => {
    expect(deployedAt(record, [shipped('z', '2026-12-01T10:00:00.000Z'), shipped('a', null)])).toBeNull()
  })
})
