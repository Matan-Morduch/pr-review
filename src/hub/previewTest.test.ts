import { describe, expect, it } from 'vitest'
import { DEVTEST_SHAPE, jobPrompt, laneOf, type Job } from './jobs'
import { isE2eKind } from './featureE2e'
import { previewShape } from './previewPrompts'
import {
  backendCheck,
  blockedByConflict,
  cardActionsOf,
  CHECK_LABEL,
  checksBlock,
  conflictFixOutcome,
  conflictFixShown,
  fixRequest,
  galleryOf,
  isBackendChange,
  isWorking,
  lineRetestRequest,
  linesOf,
  liveCases,
  liveShaOf,
  mergeableOf,
  mergeEnabled,
  mergeNoteOf,
  mergeStageOf,
  offersPreviewTest,
  parsePreviewComment,
  phaseWords,
  previewDecision,
  previewStateOf,
  type PreviewJob,
  type PreviewTest,
  reachCheck,
  retestRequest,
  runRequest,
  scoreOf,
  siblingsToCheck,
  type SiblingPr,
  skipBackendCheck,
  tokenCheck,
  untestedMergeOf,
  waitingSinceAfter,
  withFoundMedia,
} from './previewTest'
import { prFactsOf } from '../factory/prFacts'

const NOW = Date.parse('2026-12-23T12:00:00.000Z')
const at = (minutes: number) => new Date(NOW - minutes * 60_000).toISOString()
const HEAD = '3f2a9c1'.padEnd(40, '0')
const FIXED = '8be01d4'.padEnd(40, '0')

const bot = (body: string, over = {}) => ({ body, user: { login: 'github-actions[bot]' }, created_at: at(60), updated_at: at(30), ...over })
const COMMENT = '**Frontend preview**\nhttps://pr-15416.preview.anchor-hq.io (⌘/Ctrl-click to open in a new tab)\n\n<!-- fe-preview-comment -->'

describe('the preview comment', () => {
  it('gives the preview of the PR from the workflow comment', () => {
    expect(parsePreviewComment([{ body: 'LGTM', user: { login: 'dana' } }, bot(COMMENT)], 15416)).toEqual({ url: 'https://pr-15416.preview.anchor-hq.io', updatedAt: at(30) })
  })
  it('ignores a comment without the marker, by somebody else, or for another PR', () => {
    expect(parsePreviewComment([bot('https://pr-15416.preview.anchor-hq.io')], 15416)).toBeNull()
    expect(parsePreviewComment([{ ...bot(COMMENT), user: { login: 'mallory' } }], 15416)).toBeNull()
    expect(parsePreviewComment([bot(COMMENT.replace('15416', '15417'))], 15416)).toBeNull()
    expect(parsePreviewComment([bot(COMMENT.replace('https://pr-15416.preview.anchor-hq.io', 'https://evil.example'))], 15416)).toBeNull()
    expect(parsePreviewComment([], 15416)).toBeNull()
  })
  it('the button shows only on a mono PR that has one', () => {
    const comment = parsePreviewComment([bot(COMMENT)], 15416)
    const fe = ['packages/frontend/src/a.tsx']
    expect(offersPreviewTest('anchor-g/mono', comment, fe)).toBe(true)
    expect(offersPreviewTest('anchor-g/mono', null, fe)).toBe(false)
    expect(offersPreviewTest('anchor-g/playwright-e2e', comment, fe)).toBe(false)
  })
  it('is offered only on a frontend PR without backend code: the preview runs against demo’s backend', () => {
    const comment = parsePreviewComment([bot(COMMENT)], 15416)
    // mono #16005: its own backend change cannot be on demo, so its preview cannot test it.
    const mixed = ['go/servers/relationships/api/handler.go', 'go/specs/20261220-x/spec.md', 'go/lint-ratchet.json', 'packages/frontend/src/a.tsx', 'packages/anchor-i18n/src/en.json']
    expect(offersPreviewTest('anchor-g/mono', comment, mixed)).toBe(false)
    expect(offersPreviewTest('anchor-g/mono', comment, ['go/servers/business/api/invite-member.go'])).toBe(false)
    expect(offersPreviewTest('anchor-g/mono', comment, ['docs/plans/a.md', 'go/specs/x/spec.md'])).toBe(false)
    expect(offersPreviewTest('anchor-g/mono', comment, ['packages/frontend/src/a.tsx', 'go/specs/x/spec.md', 'go/lint-ratchet.json', 'node-services/scout/src/a.test.ts'])).toBe(true)
    expect(offersPreviewTest('anchor-g/mono', comment, null)).toBe(false)
  })
})

const pr = (number: number, over: Partial<SiblingPr> = {}): SiblingPr => ({ repo: 'anchor-g/mono', number, title: `PR ${number}`, state: 'open', tickets: ['ANCR-2713'], parent: null, ...over })

describe('check: the backend is merged', () => {
  const self = { repo: 'anchor-g/mono', number: 15416, tickets: ['ANCR-2713'] }
  it('looks only at the other open PRs of the same ticket', () => {
    const prs = [pr(15416), pr(15400, { state: 'merged' }), pr(15401, { state: 'closed' }), pr(15402, { tickets: ['ANCR-1'] }), pr(15403), pr(15404, { repo: 'anchor-g/playwright-e2e' })]
    expect(siblingsToCheck(self, prs).map((found) => found.number)).toEqual([15403])
  })
  it('passes when the open ones change only the frontend', () => {
    expect(backendCheck([pr(15417)], { 15417: ['packages/frontend/src/a.tsx'] })).toMatchObject({ name: 'backend', ok: true })
    expect(backendCheck([], {})).toMatchObject({ ok: true })
  })
  it('fails and names each open backend PR', () => {
    const check = backendCheck([pr(15390, { title: 'B1 contacts API' }), pr(15391), pr(15417)], { 15390: ['go/servers/a.go'], 15391: ['node-services/scout/x.ts'], 15417: ['packages/frontend/a.tsx'] })
    expect(check.ok).toBe(false)
    expect(check.text).toContain('#15390 B1 contacts API')
    expect(check.text).toContain('#15391')
    expect(check.text).not.toContain('#15417')
  })
  it('does not count a PR it could not read as merged', () => {
    expect(backendCheck([pr(15390)], { 15390: null })).toMatchObject({ ok: false, text: 'Could not read the files of #15390' })
  })
})

describe('check: only backend PRs this PR comes after block it', () => {
  const self = { repo: 'anchor-g/mono', number: 15416, tickets: ['ANCR-2713'] }
  it('a frontend PR is never backend, even when it touches docs or tests under go/', () => {
    expect(isBackendChange(['packages/frontend/src/a.tsx', 'go/specs/20261216-team-contacts-sync/work-split.md'])).toBe(false)
    expect(isBackendChange(['packages/frontend/src/a.tsx', 'go/servers/notifications/enricher/acceptance/invoice_acceptance_test.go', 'docs/plans/f2.md'])).toBe(false)
    expect(isBackendChange(['node-services/scout/src/a.test.ts', 'node-services/README.md'])).toBe(false)
    expect(isBackendChange(['go/servers/business/api/invite-member.go'])).toBe(true)
    expect(isBackendChange(['node-services/scout/src/handler.ts'])).toBe(true)
    expect(isBackendChange(['go/lint-ratchet.json'])).toBe(false)
  })
  it('a backend PR ordered after this one in the project does not block it, nor what is stacked on it', () => {
    const prs = [pr(15416), pr(15410), pr(15819), pr(15846, { parent: 15819 })]
    expect(siblingsToCheck(self, prs).map((found) => found.number)).toEqual([15410])
  })
  it('a backend PR ordered before it blocks, and so does the PR it is stacked on', () => {
    const prs = [pr(15390), pr(15500), pr(15416, { parent: 15500 }), pr(15600)]
    expect(siblingsToCheck(self, prs).map((found) => found.number)).toEqual([15390, 15500])
  })
  it('without an order for this PR every open PR of the ticket is checked', () => {
    expect(siblingsToCheck(self, [pr(15390), pr(15819)]).map((found) => found.number)).toEqual([15390, 15819])
  })
  it('the message names only the blocking backend PRs, and is green when none is left', () => {
    const prs = [pr(15416), pr(15390, { title: 'S6 contacts API' }), pr(15410, { title: 'F3 roles' }), pr(15819, { title: 'S7 portal invite' })]
    const files = { 15390: ['go/servers/a.go'], 15410: ['packages/frontend/a.tsx', 'go/specs/x/work-split.md'], 15819: ['go/servers/b.go'] }
    const check = backendCheck(siblingsToCheck(self, prs), files)
    expect(check).toMatchObject({ ok: false, text: "Backend not merged: #15390 S6 contacts API. The preview uses demo's backend." })
    expect(backendCheck(siblingsToCheck(self, [pr(15416), pr(15410), pr(15819)]), files)).toMatchObject({ ok: true, text: 'No open backend PR comes before this one' })
  })
})

describe('Test anyway: your click skips the backend check only', () => {
  const backend = { name: 'backend' as const, ok: false, text: "Backend not merged: #15390 S6. The preview uses demo's backend." }
  const preview = { name: 'preview' as const, ok: false, text: 'Waiting for the preview build of 24f87f2 to start' }
  const reached = { name: 'reachable' as const, ok: true, text: 'The preview answers on dev-vm' }
  it('a failing backend check is kept as skipped by you, with what was not merged', () => {
    expect(skipBackendCheck(backend)).toEqual({ name: 'backend', ok: true, skipped: true, text: "Backend check skipped by you. Backend not merged: #15390 S6. The preview uses demo's backend." })
    expect(skipBackendCheck({ ...backend, ok: true, text: 'No open backend PR comes before this one' })).toEqual({ ...backend, ok: true, text: 'No open backend PR comes before this one' })
  })
  it('it never skips the preview or the reach check', () => {
    expect(checksBlock([backend, preview, reached], 'wait')).toBe(true)
    expect(checksBlock([skipBackendCheck(backend), preview, reached], 'wait')).toBe(false)
    expect(checksBlock([skipBackendCheck(backend), preview, reached], 'block')).toBe(true)
    expect(checksBlock([skipBackendCheck(backend), preview, { ...reached, ok: false }], 'start')).toBe(true)
  })
})

const run = (sha: string, status = 'completed', conclusion: string | null = 'success', minutes = 10) => ({ head_sha: sha, status, conclusion, created_at: at(minutes) })

describe('check: the preview is current', () => {
  it('reads the Frontend Preview run of the head commit', () => {
    expect(previewStateOf([run('old'), run(HEAD)], HEAD)).toBe('current')
    expect(previewStateOf([run('old')], HEAD)).toBe('missing')
    expect(previewStateOf([run(HEAD, 'in_progress', null)], HEAD)).toBe('building')
    expect(previewStateOf([run(HEAD, 'completed', 'failure')], HEAD)).toBe('failed')
    expect(previewStateOf([run(HEAD, 'completed', 'failure', 20), run(HEAD, 'completed', 'success', 5)], HEAD)).toBe('current')
    expect(previewStateOf([run(HEAD, 'completed', 'cancelled', 20), run(HEAD, 'queued', null, 2)], HEAD)).toBe('building')
  })
  it('starts when current, waits while it builds and gives up after 30 minutes', () => {
    expect(previewDecision('current', HEAD, null, NOW).do).toBe('start')
    expect(previewDecision('building', HEAD, at(5), NOW)).toMatchObject({ do: 'wait', check: { ok: false, text: 'Waiting for the preview to build 3f2a9c1' } })
    expect(previewDecision('missing', HEAD, at(29), NOW).do).toBe('wait')
    expect(previewDecision('missing', HEAD, at(30), NOW)).toMatchObject({ do: 'block', check: { text: 'The preview did not run 3f2a9c1 within 30 min' } })
    expect(previewDecision('failed', HEAD, at(1), NOW)).toMatchObject({ do: 'block', check: { name: 'preview', text: 'The preview build of 3f2a9c1 failed' } })
  })
  it('says plainly when the preview does not answer the machine', () => {
    expect(reachCheck('dev-vm', { ok: true })).toMatchObject({ ok: true })
    expect(reachCheck('dev-vm', { ok: false, detail: 'status 502' })).toEqual({ name: 'reachable', ok: false, text: 'Preview not reachable from dev-vm (status 502)' })
    expect(reachCheck('dev-vm', null).text).toBe('Preview not reachable from dev-vm')
  })
})

describe('check: a PR with merge conflicts gets no preview build', () => {
  const OLD = 'c78cd03'.padEnd(40, '0')
  const pr = (over = {}) => ({ number: 15416, base: 'master', mergeable: 'conflicting' as const, liveSha: null, ...over })
  it('reads GitHub mergeable: false or dirty as conflicting, null as not known yet', () => {
    expect(mergeableOf({ mergeable: false, mergeable_state: 'dirty' })).toBe('conflicting')
    expect(mergeableOf({ mergeable: null, mergeable_state: 'unknown' })).toBe('unknown')
    expect(mergeableOf({})).toBe('unknown')
    expect(mergeableOf({ mergeable: true, mergeable_state: 'blocked' })).toBe('clean')
  })
  it('conflicting and no build of the head: fails the line at once and says why, without the 30 minute wait', () => {
    const decided = previewDecision('missing', HEAD, at(0), NOW, pr())
    expect(decided).toMatchObject({ do: 'wait', check: { name: 'preview', ok: false, conflict: true } })
    expect(decided.check.text).toBe("#15416 has merge conflicts with master, so GitHub won't build a preview of 3f2a9c1. Fix the conflicts and push. The test starts by itself once the preview is built.")
    expect(previewDecision('missing', HEAD, at(45), NOW, pr()).check.conflict).toBe(true)
  })
  it('names the commit the live preview still runs', () => {
    expect(previewDecision('missing', HEAD, at(0), NOW, pr({ liveSha: OLD })).check.text).toContain('The live preview is c78cd03.')
    expect(previewDecision('missing', HEAD, at(5), NOW, pr({ mergeable: 'clean', liveSha: OLD })).check.text).toBe('Waiting for the preview build of 3f2a9c1 to start. The live preview is c78cd03.')
    expect(previewDecision('building', HEAD, at(5), NOW, pr({ mergeable: 'clean', liveSha: OLD })).check.text).toBe('Waiting for the preview to build 3f2a9c1. The live preview is c78cd03.')
    expect(previewDecision('missing', HEAD, at(5), NOW, pr({ mergeable: 'clean', liveSha: HEAD })).check.text).toBe('Waiting for the preview build of 3f2a9c1 to start')
  })
  it('while GitHub has not worked out mergeable yet, it waits as before', () => {
    expect(previewDecision('missing', HEAD, at(5), NOW, pr({ mergeable: 'unknown' }))).toEqual({ do: 'wait', check: { name: 'preview', ok: false, text: 'Waiting for the preview build of 3f2a9c1 to start' } })
    expect(previewDecision('missing', HEAD, at(30), NOW, pr({ mergeable: 'unknown' })).do).toBe('block')
  })
  it('clean with no build waits as before; a build already there wins over the conflict', () => {
    expect(previewDecision('missing', HEAD, at(5), NOW, pr({ mergeable: 'clean' }))).toEqual({ do: 'wait', check: { name: 'preview', ok: false, text: 'Waiting for the preview build of 3f2a9c1 to start' } })
    expect(previewDecision('current', HEAD, null, NOW, pr()).do).toBe('start')
    expect(previewDecision('building', HEAD, at(5), NOW, pr()).check.conflict).toBeUndefined()
  })
  it('the live preview is the newest successful build of another commit', () => {
    expect(liveShaOf([run(OLD, 'completed', 'success', 60), run('e420448', 'completed', 'success', 120), run(HEAD, 'in_progress', null, 1)], HEAD)).toBe(OLD)
    expect(liveShaOf([run(OLD, 'completed', 'failure', 5), run('e420448', 'completed', 'success', 120)], HEAD)).toBe('e420448')
    expect(liveShaOf([], HEAD)).toBeNull()
  })
  it('the card says Blocked: merge conflicts, is not working, and keeps watching for the new head commit', () => {
    const conflict = previewDecision('missing', HEAD, at(0), NOW, pr()).check
    const waiting = test({ phase: 'waiting', runs: [], checks: [conflict] })
    expect(blockedByConflict(waiting)).toBe(true)
    expect(phaseWords(waiting)).toBe('Blocked: merge conflicts')
    expect(phaseWords(test({ phase: 'waiting', runs: [], checks: [{ name: 'preview', ok: false, text: 'Waiting for the preview build of 3f2a9c1 to start' }] }))).toBe('Waiting for the preview')
    expect(blockedByConflict(test({ phase: 'testing', checks: [conflict] }))).toBe(false)
  })
  it('the 30 minutes start again when the conflict is gone, and the saved test is not rewritten while it lasts', () => {
    const conflict = previewDecision('missing', HEAD, at(0), NOW, pr()).check
    const clean = previewDecision('missing', HEAD, at(0), NOW, pr({ mergeable: 'clean' })).check
    expect(waitingSinceAfter([conflict], clean, at(40), NOW)).toBe(new Date(NOW).toISOString())
    expect(waitingSinceAfter([conflict], conflict, at(40), NOW)).toBe(at(40))
    expect(waitingSinceAfter([clean], clean, at(40), NOW)).toBe(at(40))
  })
})

const test = (over: Partial<PreviewTest> = {}): PreviewTest => ({
  pr: 'anchor-g/mono#15416',
  repo: 'anchor-g/mono',
  number: 15416,
  ticket: 'ANCR-2713',
  prTicket: 'ANCR-2713',
  title: 'F1 pending contacts',
  url: 'https://pr-15416.preview.anchor-hq.io',
  branch: 'ancr-2713-f1-pending-contacts',
  mine: true,
  machine: 'dev-vm',
  phase: 'testing',
  checks: [],
  waitingSince: null,
  testedSha: HEAD,
  runs: ['r1'],
  added: [],
  removed: [],
  notBug: [],
  fixes: [],
  startedAt: at(100),
  ...over,
})

const BUG = { case: 'TC-004', title: 'Row menu deletes a pending contact', summary: 'The row menu still deletes a pending contact.', area: 'frontend', sure: true, steps: [], actual: 'It is deleted', expected: 'Delete is disabled', why: '', dev: '', media: [{ file: 'tc-004.png', caption: 'The row menu' }] }
const REPORT = {
  passed: 3,
  failed: 1,
  cases: [
    { id: 'TC-001', title: 'Flag CRM_PENDING_CONTACTS is on for the test business', passed: true, note: '' },
    { id: 'TC-002', title: 'Pending badge on invited contacts', passed: true, note: '' },
    { id: 'TC-003', title: 'Invitation sent toast', passed: true, note: '' },
    { id: 'TC-004', title: 'A pending contact cannot be deleted', passed: false, note: 'deleted from the row menu' },
  ],
  bugs: [BUG],
  questions: [],
  reachable: true,
}
const job = (id: string, over: Partial<PreviewJob> = {}): PreviewJob => ({ id, kind: 'preview-test', state: 'done', createdAt: at(90), finishedAt: at(60), input: { sha: HEAD }, result: REPORT, ...over })
const fixJob = (over: Partial<PreviewJob> = {}): PreviewJob => job('f1', { kind: 'preview-fix', createdAt: at(50), finishedAt: at(40), result: { pushed: true, commit: FIXED, summary: 'Hid Delete' }, ...over })

describe('the list: one line per change, its colour', () => {
  it('is grey while the run has written only its case list', () => {
    const texts = ['Planning.\n[case:TC-001] Flag is on\n[case:TC-002] Pending badge\n', '[case-pass:TC-001]\n[case-bug:TC-002] no badge']
    expect(liveCases(texts.slice(0, 1))).toEqual({ planned: [{ id: 'TC-001', title: 'Flag is on' }, { id: 'TC-002', title: 'Pending badge' }], passed: [], bugs: {}, setup: {} })
    const running = job('r1', { state: 'running', result: null, live: liveCases(texts.slice(0, 1)) })
    expect(linesOf(test(), [running]).map((line) => [line.id, line.state])).toEqual([['TC-001', 'grey'], ['TC-002', 'grey']])
    const later = job('r1', { state: 'running', result: null, live: liveCases(texts) })
    expect(linesOf(test(), [later]).map((line) => [line.id, line.state, line.note])).toEqual([['TC-001', 'green', ''], ['TC-002', 'red', 'no badge']])
  })
  it('is green for a pass and red with its bug and pictures for a bug', () => {
    const lines = linesOf(test(), [job('r1')])
    expect(lines.map((line) => line.state)).toEqual(['green', 'green', 'green', 'red'])
    expect(lines[3]).toMatchObject({ title: 'A pending contact cannot be deleted', note: BUG.summary, jobId: 'r1', bug: { expected: 'Delete is disabled' }, media: [{ file: 'tc-004.png' }] })
    expect(scoreOf(lines)).toBe('3 of 4 pass · 1 bug')
  })
  it('is yellow from your Fix click until the retest answers', () => {
    const fixing = linesOf(test({ fixes: [{ case: 'TC-004', job: 'f1', at: at(50) }] }), [job('r1'), fixJob({ state: 'running', finishedAt: null, result: null })])
    expect(fixing[3]).toMatchObject({ state: 'yellow', note: 'fixing in this PR…', fix: { stage: 'fixing' } })
    const pushed = linesOf(test({ fixes: [{ case: 'TC-004', job: 'f1', at: at(50) }] }), [job('r1'), fixJob()])
    expect(pushed[3]).toMatchObject({ state: 'yellow', note: 'fix pushed · retesting when the preview updates', fix: { stage: 'pushed', commit: FIXED } })
    const retest = job('r2', { state: 'running', createdAt: at(10), finishedAt: null, result: null, input: { only: 'TC-004: A pending contact cannot be deleted\nTC-002: Pending badge', sha: FIXED }, live: liveCases(['[case:TC-004] A pending contact cannot be deleted\n[case:TC-002] Pending badge']) })
    const retesting = linesOf(test({ runs: ['r1', 'r2'], fixes: [{ case: 'TC-004', job: 'f1', at: at(50) }] }), [job('r1'), fixJob(), retest])
    expect(retesting[3]).toMatchObject({ state: 'yellow', note: 'retesting' })
    const green = { ...REPORT, cases: [{ ...REPORT.cases[3], passed: true, note: '' }, REPORT.cases[1]], bugs: [] }
    const done = linesOf(test({ runs: ['r1', 'r2'], fixes: [{ case: 'TC-004', job: 'f1', at: at(50) }] }), [job('r1'), fixJob(), { ...retest, state: 'done', finishedAt: at(1), result: green }])
    expect(done.map((line) => line.state)).toEqual(['green', 'green', 'green', 'green'])
  })
  it('stays red and says so when the fix pushed nothing', () => {
    const lines = linesOf(test({ fixes: [{ case: 'TC-004', job: 'f1', at: at(50) }] }), [job('r1'), fixJob({ result: { pushed: false, summary: 'The hook failed' } })])
    expect(lines[3]).toMatchObject({ state: 'red', note: 'The fix did not go through: The hook failed', fix: { stage: 'failed' } })
  })
  it('keeps your Not a bug, hides what you removed and adds what you asked for, grey', () => {
    const lines = linesOf(test({ notBug: ['TC-004', 'TC-001'], removed: ['TC-003'], added: [{ id: 'A1', title: 'Layout at mobile width' }] }), [job('r1')])
    expect(lines.map((line) => [line.id, line.state])).toEqual([['TC-001', 'green'], ['TC-002', 'green'], ['TC-004', 'not-a-bug'], ['A1', 'grey']])
    expect(lines[3]).toMatchObject({ added: true, note: 'added · tested in the next run' })
  })
})

describe('Merge is enabled only when every line is green or Not a bug', () => {
  const lines = (over: Partial<PreviewTest> = {}, jobs: PreviewJob[] = [job('r1')]) => linesOf(test(over), jobs)
  it('stays off with a bug, a grey line, a yellow line, nothing tested, or while it works', () => {
    expect(mergeEnabled(lines(), false)).toBe(false)
    expect(mergeEnabled(lines({ notBug: ['TC-004'], added: [{ id: 'A1', title: 'x' }] }), false)).toBe(false)
    expect(mergeEnabled(lines({ fixes: [{ case: 'TC-004', job: 'f1', at: at(50) }] }, [job('r1'), fixJob()]), false)).toBe(false)
    expect(mergeEnabled([], false)).toBe(false)
    expect(mergeEnabled(lines({ notBug: ['TC-004'] }), true)).toBe(false)
  })
  it('turns on once the bug is marked Not a bug, or removed', () => {
    expect(mergeEnabled(lines({ notBug: ['TC-004'] }), false)).toBe(true)
    expect(mergeEnabled(lines({ removed: ['TC-004'] }), false)).toBe(true)
  })
  it('knows when a run or a fix of the test still works', () => {
    expect(isWorking(test(), [job('r1', { state: 'queued' })])).toBe(true)
    expect(isWorking(test({ fixes: [{ case: 'TC-004', job: 'f1', at: at(1) }] }), [job('r1'), fixJob({ state: 'running' })])).toBe(true)
    expect(isWorking(test(), [job('r1'), job('other', { state: 'running' })])).toBe(false)
  })
})

describe('the automatic retest after a fix', () => {
  const fixed = test({ fixes: [{ case: 'TC-004', job: 'f1', at: at(50) }] })
  const jobs = [job('r1'), fixJob()]
  const current = { state: 'current' as const, headSha: FIXED }
  it('fires once the fix is pushed and the preview runs a newer commit: the fixed line and the green ones', () => {
    const request = retestRequest(fixed, jobs, current)
    expect(request).toMatchObject({ kind: 'preview-test', subject: 'preview:anchor-g/mono#15416', input: { sha: FIXED } })
    expect(request?.input.only?.split('\n')).toEqual(['TC-004: A pending contact cannot be deleted', 'TC-001: Flag CRM_PENDING_CONTACTS is on for the test business', 'TC-002: Pending badge on invited contacts', 'TC-003: Invitation sent toast'])
  })
  it('waits while the preview still shows the tested commit, builds, failed, or a job still works', () => {
    expect(retestRequest(fixed, jobs, { state: 'current', headSha: HEAD })).toBeNull()
    expect(retestRequest(fixed, jobs, { state: 'building', headSha: FIXED })).toBeNull()
    expect(retestRequest(fixed, jobs, { state: 'failed', headSha: FIXED })).toBeNull()
    expect(retestRequest(fixed, [job('r1'), fixJob({ state: 'running', result: null })], current)).toBeNull()
  })
  it('never fires without a pushed fix, after you stopped, or twice for the same fix', () => {
    expect(retestRequest(test(), [job('r1')], current)).toBeNull()
    expect(retestRequest(fixed, [job('r1'), fixJob({ result: { pushed: false } })], current)).toBeNull()
    expect(retestRequest({ ...fixed, phase: 'stopped' }, jobs, current)).toBeNull()
    const again = job('r2', { createdAt: at(30), finishedAt: at(5), input: { only: 'TC-004: x', sha: FIXED } })
    expect(retestRequest({ ...fixed, runs: ['r1', 'r2'], testedSha: FIXED }, [...jobs, again], { state: 'current', headSha: `${FIXED.slice(0, 39)}9` })).toBeNull()
  })
  it('is only ever a preview dev test, never feature E2E', () => {
    const kinds = [retestRequest(fixed, jobs, current), retestRequest(fixed, jobs, { state: 'current', headSha: 'x'.repeat(40) })].map((request) => request?.kind ?? '')
    expect(kinds).toEqual(['preview-test', 'preview-test'])
    expect(kinds.filter(isE2eKind)).toEqual([])
  })
})

describe('pictures of every line, pass or fail', () => {
  const PICTURED = {
    ...REPORT,
    cases: [
      { ...REPORT.cases[0], media: [{ file: 'tc-001-dashboard.png', caption: 'Flag on' }] },
      { ...REPORT.cases[1], media: [{ file: 'tc-002-step-1.png', caption: 'Pending badge' }, { file: 'tc-002-step-2.png', caption: 'Badge tooltip' }] },
      REPORT.cases[2],
      { ...REPORT.cases[3], media: [{ file: 'tc-004-final.png', caption: 'Row menu open' }] },
    ],
  }
  it('a green line carries the pictures of its case', () => {
    const lines = linesOf(test(), [job('r1', { result: PICTURED })])
    expect(lines[1]).toMatchObject({ state: 'green', jobId: 'r1', media: [{ file: 'tc-002-step-1.png' }, { file: 'tc-002-step-2.png' }] })
  })
  it('a red line keeps the pictures of its bug and adds those of its case', () => {
    const lines = linesOf(test(), [job('r1', { result: PICTURED })])
    expect(lines[3].media.map((media) => media.file)).toEqual(['tc-004.png', 'tc-004-final.png'])
  })
  it('the run folder adds pictures named by case id that the answer did not list, once', () => {
    const lines = withFoundMedia(linesOf(test(), [job('r1', { result: PICTURED })]), { r1: ['tc-002-step-1.png', 'tc-003-step-1.png', 'TC-003_menu.png', 'tc-0031.png', 'setup-client.png', 'tc-004.png', 'notes.txt'] })
    expect(lines[1].media.map((media) => media.file)).toEqual(['tc-002-step-1.png', 'tc-002-step-2.png'])
    expect(lines[2].media).toEqual([{ file: 'tc-003-step-1.png', caption: '' }, { file: 'TC-003_menu.png', caption: '' }])
    expect(lines[3].media.map((media) => media.file)).toEqual(['tc-004.png', 'tc-004-final.png'])
  })
  it('a line still being tested, or of a run with no folder, gains nothing', () => {
    const running = job('r1', { state: 'running', result: null, live: liveCases(['[case:TC-001] Flag is on']) })
    expect(withFoundMedia(linesOf(test(), [running]), { r1: ['tc-001-a.png'] })[0].media).toEqual([])
    expect(withFoundMedia(linesOf(test(), [job('r1')]), {})[0].media).toEqual([])
  })
  it('the gallery holds every picture of every line in list order, captioned with its line', () => {
    const lines = linesOf(test({ removed: ['TC-001'] }), [job('r1', { result: PICTURED })])
    expect(galleryOf(lines)).toEqual([
      { jobId: 'r1', file: 'tc-002-step-1.png', caption: 'TC-002 · Pending badge on invited contacts: Pending badge', line: 'TC-002', state: 'green' },
      { jobId: 'r1', file: 'tc-002-step-2.png', caption: 'TC-002 · Pending badge on invited contacts: Badge tooltip', line: 'TC-002', state: 'green' },
      { jobId: 'r1', file: 'tc-004.png', caption: 'TC-004 · A pending contact cannot be deleted: The row menu', line: 'TC-004', state: 'red' },
      { jobId: 'r1', file: 'tc-004-final.png', caption: 'TC-004 · A pending contact cannot be deleted: Row menu open', line: 'TC-004', state: 'red' },
    ])
  })
  it('a picture with no caption is captioned with its line alone; lines of different runs keep their own run', () => {
    const retest = job('r2', { createdAt: at(10), finishedAt: at(5), input: { sha: FIXED, only: 'TC-004: x' }, result: { ...REPORT, cases: [{ ...REPORT.cases[3], passed: true, note: '', media: [{ file: 'tc-004-after.png', caption: '' }] }], bugs: [] } })
    const lines = linesOf(test({ runs: ['r1', 'r2'] }), [job('r1', { result: PICTURED }), retest])
    expect(galleryOf(lines).filter((picture) => picture.line === 'TC-004')).toEqual([{ jobId: 'r2', file: 'tc-004-after.png', caption: 'TC-004 · A pending contact cannot be deleted', line: 'TC-004', state: 'green' }])
    expect(galleryOf(lines)[0].jobId).toBe('r1')
  })
})

describe('the jobs', () => {
  const asJob = (request: { kind: string; subject: string; input: Record<string, string> }): Job => ({ id: 'x', ticket: 'ANCR-2713', kind: request.kind as Job['kind'], subject: request.subject, input: request.input, state: 'queued', by: 'you', createdAt: at(1), startedAt: null, finishedAt: null, result: null, answer: null, seen: false })
  const settings = { fullstack: null, slackChannel: null, readChannels: [], auto: false }
  it('the dev test prompt targets the preview, this PR only, with the flag first and the cases written early', () => {
    const prompt = jobPrompt(asJob(runRequest(test(), HEAD)), settings, '/home/m/.pr-review/anchor-demo.mjs')
    for (const words of ['https://pr-15416.preview.anchor-hq.io, not demo', 'gh pr diff 15416', 'No plan approval gate', 'TC-001, is always: find the feature flag', '[case:TC-001]', 'Run Playwright locally on this machine only, never in CI', 'no push to playwright-e2e', 'BASE_URL=https://pr-15416.preview.anchor-hq.io and API_URL unset', 'tests/helpers/auth', 'never with a hardcoded demo URL', 'test-results', 'Never merge a pull request', 'anchor-demo.mjs', '"reachable"', '"case"'])
      expect([words, prompt.toLowerCase().includes(words.toLowerCase())]).toEqual([words, true])
    expect(prompt).not.toMatch(/base_url|gh workflow run/)
  })
  it('every case, pass or fail, gets a picture of its final screen named by its id', () => {
    const prompt = jobPrompt(asJob(runRequest(test(), HEAD)), settings, '/home/m/.pr-review/anchor-demo.mjs')
    for (const words of ['Every case, passed or failed, gets at least one screenshot', 'final state of the screen that proves it', 'tooltip or menu open', 'disabled', 'starts with its case id in lower case, such as tc-002-badge-tooltip.png', 'in "media" of that case', 'A failed case also keeps its video'])
      expect([words, prompt.includes(words)]).toEqual([words, true])
  })
  it('the answer shape adds the case of each bug and whether the preview answered', () => {
    expect(previewShape(DEVTEST_SHAPE)).toContain('"reachable": true | false, "bugs": [{"case":')
    expect(previewShape(DEVTEST_SHAPE)).toContain('"passed": true, "kind": "for a failure only: \\"bug\\", or \\"setup\\"')
  })
  it('the prompt tells setup problems from bugs: a missing token or a flag that cannot be opened is setup', () => {
    const prompt = jobPrompt(asJob(runRequest(test(), HEAD)), settings, '/home/m/.pr-review/anchor-demo.mjs')
    for (const words of ['[case-setup:TC-001]', 'a setup problem, never a bug', 'no Backoffice token', '"kind": "setup"', 'leave it out of "bugs"', 'when the demo script cannot open it'])
      expect([words, prompt.includes(words)]).toEqual([words, true])
  })
  it('a setup retest says so, and is not a retest after a fix', () => {
    const request = { ...runRequest(test(), HEAD), input: { ...runRequest(test(), HEAD).input, only: 'TC-001: Flag is on', reason: 'setup' } }
    const prompt = jobPrompt(asJob(request), settings, '/home/m/.pr-review/anchor-demo.mjs')
    expect(prompt).toContain('could not be tested because of a setup problem')
    expect(prompt).toContain('TC-001: Flag is on')
    expect(prompt).not.toContain('This is a retest after a fix')
  })
  it('a fix goes to the PR branch with the ticket in the commit, through the push tool, hooks on', () => {
    const [line] = linesOf(test(), [job('r1')]).filter((found) => found.state === 'red')
    const request = fixRequest({ test: test(), line, context: 'the row menu deletes', pushTool: '/home/m/.pr-review/push-pr-branch.cjs' })
    expect(request).toMatchObject({ kind: 'preview-fix', input: { branch: 'ancr-2713-f1-pending-contacts', case: 'TC-004', from: 'r1' } })
    const prompt = jobPrompt(asJob(request), settings)
    for (const words of ['[ANCR-2713] summary', 'Never pass --no-verify', 'node /home/m/.pr-review/push-pr-branch.cjs', 'origin/ancr-2713-f1-pending-contacts', 'No new pull request, no Linear ticket', 'run the affected tests']) expect([words, prompt.includes(words)]).toEqual([words, true])
  })
  it('two fixes of the same PR wait for each other; fixes of two PRs do not', () => {
    const [line] = linesOf(test(), [job('r1')]).filter((found) => found.state === 'red')
    const one = asJob(fixRequest({ test: test(), line, context: '', pushTool: '/t' }))
    const two = asJob(fixRequest({ test: test(), line: { ...line, id: 'TC-009' }, context: '', pushTool: '/t' }))
    const other = asJob(fixRequest({ test: test({ pr: 'anchor-g/mono#15417' }), line, context: '', pushTool: '/t' }))
    expect(one.subject).not.toBe(two.subject)
    expect(laneOf(one)).toBe(laneOf(two))
    expect(laneOf(other)).not.toBe(laneOf(one))
  })
})

describe('Fix conflicts with Claude', () => {
  const conflict = { name: 'preview' as const, ok: false, conflict: true, text: '#15416 has merge conflicts with master' }
  const blocked = (over: Partial<PreviewTest> = {}) => test({ phase: 'waiting', runs: [], checks: [conflict], ...over })
  const fix = (state: 'running' | 'pushed' | 'failed', note = '') => ({ run: 'anchor-g/mono#15416', id: 'r1', state, note, at: at(1) })
  it('is offered on your own PR while it is blocked by merge conflicts, and never on a teammate’s', () => {
    expect(conflictFixShown(blocked(), false)).toEqual({ show: 'offer' })
    expect(conflictFixShown(blocked({ mine: false }), false)).toBeNull()
    expect(conflictFixShown(test({ phase: 'waiting', runs: [], checks: [{ name: 'preview', ok: false, text: 'Waiting for the preview build of 3f2a9c1 to start' }] }), false)).toBeNull()
    expect(conflictFixShown(test(), false)).toBeNull()
  })
  it('is offered too when another check also stopped it: the conflicts need fixing either way', () => {
    expect(conflictFixShown(blocked({ phase: 'blocked', checks: [{ name: 'backend', ok: false, text: 'Backend not merged: #15390' }, conflict] }), false)).toEqual({ show: 'offer' })
    expect(conflictFixShown(blocked({ phase: 'testing', checks: [conflict] }), false)).toBeNull()
  })
  it('while Claude works it says so and links to the run, even after the conflict is gone', () => {
    expect(conflictFixShown(blocked({ conflictFix: fix('running') }), true)).toEqual({ show: 'running', run: 'anchor-g/mono#15416' })
    expect(conflictFixShown(test({ phase: 'waiting', runs: [], checks: [], conflictFix: fix('running') }), true)).toEqual({ show: 'running', run: 'anchor-g/mono#15416' })
  })
  it('a run that ended without an answer, or a failed one, shows why and offers the fix again', () => {
    expect(conflictFixShown(blocked({ conflictFix: fix('running') }), false)).toEqual({ show: 'failed', note: 'Claude ended without an answer. Test again.', run: 'anchor-g/mono#15416' })
    expect(conflictFixShown(blocked({ conflictFix: fix('failed', 'Claude stopped: two implementations of the roles column.') }), false)).toEqual({ show: 'failed', note: 'Claude stopped: two implementations of the roles column.', run: 'anchor-g/mono#15416' })
    expect(conflictFixShown(test({ phase: 'waiting', runs: [], checks: [], conflictFix: fix('failed', 'x') }), false)).toBeNull()
  })
  it('after the push it says so until GitHub sees the new commit, then the usual wait takes over', () => {
    expect(conflictFixShown(blocked({ conflictFix: fix('pushed', 'Claude merged master in and pushed.') }), false)).toEqual({ show: 'pushed', note: 'Claude merged master in and pushed.', run: 'anchor-g/mono#15416' })
    expect(conflictFixShown(test({ phase: 'waiting', runs: [], checks: [], conflictFix: fix('pushed', 'x') }), false)).toBeNull()
  })
  it('reads the answer of the merge queue’s fix: only pushed is pushed, everything else is a reason', () => {
    expect(conflictFixOutcome({ result: 'pushed', logicChanged: false, summary: 'Kept both enum entries.' }, '')).toEqual({ state: 'pushed', note: 'Claude merged the base branch in and pushed. Kept both enum entries.' })
    expect(conflictFixOutcome({ result: 'pushed', logicChanged: true, summary: 'Followed a rename.' }, '')).toEqual({ state: 'pushed', note: 'Claude merged the base branch in and pushed, and it changes behaviour: review it. Followed a rename.' })
    expect(conflictFixOutcome({ result: 'stopped', logicChanged: false, summary: 'Two implementations of the roles column.' }, '')).toEqual({ state: 'failed', note: 'Claude stopped: resolving it needs a decision from you. Two implementations of the roles column.' })
    expect(conflictFixOutcome({ result: 'hook-blocked', logicChanged: false, summary: 'lint-staged failed on go/x.go.' }, '')).toEqual({ state: 'failed', note: 'Claude stopped: a check before the commit failed on files this PR does not change. lint-staged failed on go/x.go.' })
    expect(conflictFixOutcome({ result: 'blocked', logicChanged: false, summary: 'A rebase is in progress.' }, '')).toEqual({ state: 'failed', note: 'Somebody works in the folder of this PR, so Claude changed nothing. Try again later. A rebase is in progress.' })
    expect(conflictFixOutcome(null, 'Error: ssh failed')).toEqual({ state: 'failed', note: 'Claude could not merge the base branch in: Error: ssh failed' })
    expect(conflictFixOutcome(null, '')).toEqual({ state: 'failed', note: 'Claude could not merge the base branch in: no answer' })
  })
})

describe('check: the demo Backoffice token is on the machine', () => {
  const devVm = { name: 'dev-vm', host: 'dev-vm' }
  const homebox = { name: 'homebox', host: 'homebox' }
  it('is the fourth check, by its own name', () => {
    expect(CHECK_LABEL.token).toBe('Backoffice token')
  })
  it('passes when the file is there, never saying what is in it', () => {
    expect(tokenCheck(devVm, { ok: true }, [])).toEqual({ name: 'token', ok: true, text: 'The demo Backoffice token is on dev-vm' })
  })
  it('fails with the command that copies it from a machine that has one; the app never runs it', () => {
    expect(tokenCheck(devVm, { ok: false }, [homebox])).toEqual({
      name: 'token',
      ok: false,
      text: "No demo Backoffice token on dev-vm, so Claude can't turn the feature flag on. Copy it from a machine that has one: ssh homebox 'cat ~/.pr-review/demo-backoffice-token' | ssh dev-vm 'umask 077; mkdir -p ~/.pr-review && cat > ~/.pr-review/demo-backoffice-token'",
    })
  })
  it('says where it must go when no known machine has one', () => {
    expect(tokenCheck(devVm, { ok: false }, []).text).toBe("No demo Backoffice token on dev-vm, so Claude can't turn the feature flag on. No known machine has one: it goes in ~/.pr-review/demo-backoffice-token on dev-vm, readable only by you.")
  })
  it('fails when the machine did not answer', () => {
    expect(tokenCheck(devVm, null, [homebox])).toEqual({ name: 'token', ok: false, text: 'Could not check the demo Backoffice token on dev-vm' })
  })
  it('blocks the run, and Test anyway does not skip it', () => {
    const missing = tokenCheck(devVm, { ok: false }, [])
    expect(checksBlock([{ name: 'backend', ok: true, text: '' }, missing], 'start')).toBe(true)
    expect(skipBackendCheck(missing)).toEqual(missing)
  })
})

describe('a setup problem is not a bug', () => {
  const SETUP = { ...REPORT, passed: 3, failed: 1, cases: [{ id: 'TC-001', title: 'Flag CRM_TEAM_CONTACTS_SYNC_UI is on for the test vendor', passed: false, kind: 'setup', note: 'No Backoffice token on homebox, so the flag could not be opened' }, ...REPORT.cases.slice(1, 3)], bugs: [] }
  it('a case the run marks setup is its own line, with what is missing and no bug', () => {
    const lines = linesOf(test(), [job('r1', { result: SETUP })])
    expect(lines[0]).toMatchObject({ id: 'TC-001', state: 'setup', note: 'No Backoffice token on homebox, so the flag could not be opened', bug: null })
    expect(scoreOf(lines)).toBe('2 of 3 pass · 1 setup problem')
  })
  it('an older answer that lists its bugs without a case never gives a bug to a setup line', () => {
    const lines = linesOf(test(), [job('r1', { result: { ...SETUP, cases: [...SETUP.cases, REPORT.cases[3]], bugs: [{ ...BUG, case: undefined }] } })])
    expect(lines.map((line) => [line.id, line.state, line.bug?.title ?? null])).toEqual([['TC-001', 'setup', null], ['TC-002', 'green', null], ['TC-003', 'green', null], ['TC-004', 'red', BUG.title]])
  })
  it('shows while the run works, from its [case-setup:…] line', () => {
    const live = liveCases(['[case:TC-001] Flag is on\n[case:TC-002] Pending badge\n[case-setup:TC-001] no Backoffice token on homebox'])
    expect(live.setup).toEqual({ 'TC-001': 'no Backoffice token on homebox' })
    expect(linesOf(test(), [job('r1', { state: 'running', result: null, live })]).map((line) => [line.id, line.state, line.note])).toEqual([['TC-001', 'setup', 'no Backoffice token on homebox'], ['TC-002', 'grey', 'not tested yet']])
  })
  it('keeps Merge off until it is green or marked Not a bug', () => {
    expect(mergeEnabled(linesOf(test(), [job('r1', { result: SETUP })]), false)).toBe(false)
    const marked = linesOf(test({ notBug: ['TC-001'] }), [job('r1', { result: SETUP })])
    expect(marked[0].state).toBe('not-a-bug')
    expect(mergeEnabled(marked, false)).toBe(true)
  })
  it('Retest this line runs only that line again, said to be a setup retest', () => {
    const jobs = [job('r1', { result: SETUP })]
    const request = lineRetestRequest(test(), jobs, 'TC-001', HEAD)
    expect(request).toMatchObject({ kind: 'preview-test', input: { sha: HEAD, only: 'TC-001: Flag CRM_TEAM_CONTACTS_SYNC_UI is on for the test vendor', reason: 'setup' } })
  })
  it('Retest this line refuses while a run works, for a line that is no setup problem, and after the PR moved', () => {
    const jobs = [job('r1', { result: SETUP })]
    expect(lineRetestRequest(test({ runs: ['r1', 'r2'] }), [...jobs, job('r2', { state: 'running', result: null })], 'TC-001', HEAD)).toBe('Wait until the test has finished')
    expect(lineRetestRequest(test(), jobs, 'TC-002', HEAD)).toBe('Only a setup problem is retested on its own')
    expect(lineRetestRequest(test(), jobs, 'TC-001', FIXED)).toBe('The PR has a new commit since this test: Test again')
  })
})

describe('while it merges the card offers no second Merge and no change to the test', () => {
  const facts = (merge: { state: 'queued' | 'merged' | 'stopped'; note: string } | null, prState = 'open') =>
    prFactsOf({ pr: { state: prState, headSha: 'a', author: { login: 'me' } } as never, review: { cycles: [], approval: { sha: 'a', fingerprint: 'f', at: '' }, target: null } as never, run: null, now: 0, merge, allViewed: false } as never)
  it('reads the stage from the same merge facts as the status bar', () => {
    expect(mergeStageOf(facts(null))).toBe(null)
    expect(mergeStageOf(facts({ state: 'queued', note: 'GitHub is still working out whether it can merge' }))).toBe('merging')
    expect(mergeStageOf(facts({ state: 'stopped', note: 'conflicts' }))).toBe(null)
    expect(mergeStageOf(facts({ state: 'merged', note: '' }))).toBe('merged')
    expect(mergeStageOf(facts(null, 'merged'))).toBe('merged')
  })
  const idle = { offered: true, mine: true, working: false, phase: 'testing' as const, conflict: false, yellow: false }
  it('offers Merge, Test again and edits when nothing merges', () => {
    expect(cardActionsOf({ ...idle, stage: null })).toEqual({ edit: true, stopTest: false, testAgain: true, merge: 'button' })
    expect(cardActionsOf({ ...idle, mine: false, stage: null }).merge).toBe(null)
  })
  it('shows Merging… in place of Merge and no Test again or edits while it merges', () => {
    expect(cardActionsOf({ ...idle, stage: 'merging' })).toEqual({ edit: false, stopTest: false, testAgain: false, merge: 'merging' })
    expect(cardActionsOf({ ...idle, phase: 'blocked', stage: 'merging' }).testAgain).toBe(false)
    expect(cardActionsOf({ ...idle, working: true, stage: 'merging' }).stopTest).toBe(true)
  })
  it('shows Merged and no button at all once merged', () => {
    expect(cardActionsOf({ ...idle, working: true, stage: 'merged' })).toEqual({ edit: false, stopTest: false, testAgain: false, merge: 'merged' })
  })
  it('keeps an earlier test of a PR no longer offered as history only: the normal merge is in the bar', () => {
    expect(cardActionsOf({ ...idle, offered: false, stage: null })).toEqual({ edit: false, stopTest: false, testAgain: false, merge: null })
    expect(cardActionsOf({ ...idle, offered: false, working: true, stage: null }).stopTest).toBe(true)
  })
})

describe('you can always merge without the preview test', () => {
  const base = { stage: null, offered: true, mine: true, tested: true, mergeEnabled: false, notGreen: 1 } as const
  it('offers Merge without testing before any test, with no question', () => {
    expect(untestedMergeOf({ ...base, tested: false, notGreen: 0 })).toEqual({ label: 'Merge without testing', confirm: null })
  })
  it('offers Merge anyway while it runs, is blocked or has lines not green, and asks first in the page', () => {
    expect(untestedMergeOf({ ...base, notGreen: 2 })).toEqual({ label: 'Merge anyway', confirm: '2 lines are not green. Merge anyway? It goes to the merge queue like any PR.' })
    expect(untestedMergeOf({ ...base, notGreen: 0 })).toEqual({ label: 'Merge anyway', confirm: 'The preview test has not finished. Merge anyway? It goes to the merge queue like any PR.' })
  })
  it('is not needed once Merge is on, nor on a teammate’s PR, a PR it does not apply to, or while it merges', () => {
    expect(untestedMergeOf({ ...base, mergeEnabled: true, notGreen: 0 })).toBe(null)
    expect(untestedMergeOf({ ...base, mine: false })).toBe(null)
    expect(untestedMergeOf({ ...base, offered: false })).toBe(null)
    expect(untestedMergeOf({ ...base, stage: 'merging' })).toBe(null)
    expect(untestedMergeOf({ ...base, stage: 'merged' })).toBe(null)
  })
  it('notes on the card when it merges without a full pass', () => {
    expect(mergeNoteOf({ stage: 'merging', tested: false, mergeEnabled: false, notGreen: 0 })).toBe('Merging without the preview test')
    expect(mergeNoteOf({ stage: 'merged', tested: false, mergeEnabled: false, notGreen: 0 })).toBe('Merged without the preview test')
    expect(mergeNoteOf({ stage: 'merged', tested: true, mergeEnabled: false, notGreen: 1 })).toBe('Merged with 1 line not green')
    expect(mergeNoteOf({ stage: 'merging', tested: true, mergeEnabled: false, notGreen: 3 })).toBe('Merging with 3 lines not green')
    expect(mergeNoteOf({ stage: 'merged', tested: true, mergeEnabled: false, notGreen: 0 })).toBe('Merged before the preview test finished')
    expect(mergeNoteOf({ stage: 'merged', tested: true, mergeEnabled: true, notGreen: 0 })).toBe(null)
    expect(mergeNoteOf({ stage: null, tested: false, mergeEnabled: false, notGreen: 0 })).toBe(null)
  })
})
