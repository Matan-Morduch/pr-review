import { describe, expect, it } from 'vitest'
import type { Job } from './jobs'
import {
  E2E_KINDS,
  e2eBugTicket,
  e2eDirOf,
  e2eFlowOf,
  e2eInputProblem,
  e2eOffered,
  e2ePrompt,
  e2eSlug,
  e2eSubject,
  e2eSummary,
  e2eTargetOf,
  filedBugsOf,
  isE2eKind,
  mayStartE2e,
  parseE2ePlan,
  parseE2eRun,
  parseE2eShip,
  pickE2eMachine,
  readinessOf,
  shipComment,
  testidRequestText,
} from './featureE2e'

const T = 'ANCR-2713'
let clock = 0
const at = () => new Date(Date.UTC(2026, 11, 1, 10, clock++)).toISOString()
const job = (over: Partial<Job>): Job => {
  const createdAt = at()
  return { id: `j${clock}`, ticket: T, kind: 'e2e-plan', subject: e2eSubject(T), input: {}, state: 'done', by: 'you', createdAt, startedAt: createdAt, finishedAt: at(), result: {}, answer: '', seen: false, ...over }
}

const PLAN = {
  plan: 'dev-test-plans/ANCR-2713-team-contacts.md',
  suites: [{ name: 'Invite becomes contact', cases: 9, verified: true, blocked: 0 }, { name: 'Pending invitation protected', cases: 7, verified: false, blocked: 2 }],
  cases: 16,
  fixtureGroups: 6,
  fullRunMinutes: 25,
  blocked: [{ tc: 'TC-011', why: 'no testid on the pending pill' }],
  questions: ['Should a removed member keep its notes?', ''],
  testids: [{ element: 'Pending pill', surface: 'Team members page', pr: 'anchor-g/mono#15001', enum: 'TeamMembersTestIds', tcs: ['TC-011', 'TC-012'] }, { element: 'x', surface: 'y', pr: 'bad pr', enum: '', tcs: [] }],
  unverified: ['the resend toast'],
  summary: 'Plan ready.',
}

const RUN = {
  passed: 38,
  productBugs: 1,
  flaky: 1,
  testFixed: 2,
  blocked: 0,
  cases: [{ id: 'TC-001', title: 'Invite shows the contact', verdict: 'pass', note: '', media: [] }, { id: 'TC-014', title: 'Resend keeps the old email', verdict: 'product bug', note: 'old email shown', media: [{ file: 'tc-014.png', caption: 'the old email' }, { file: '../x.png', caption: 'bad' }] }],
  bugs: [{ tc: 'TC-014', title: 'Resend keeps the old contact email', summary: 'The contact keeps the old email after a resend.', steps: [{ text: 'Invite a member', media: '' }, { text: 'Change the email and resend', media: 'tc-014-step-2.png' }], expected: 'The new email', source: 'AC 3', actual: 'The old email', reproduced: '2/2', suspect: 'go/contacts/sync.go:40 — keeps the first email', rerun: 'npx playwright test -g "TC-014"', media: [{ file: 'tc-014.png', caption: 'the old email' }] }],
  flakyCases: [{ tc: 'TC-031', title: 'Remove times out', note: '1 of 3 timed out' }],
  questions: [],
  spec: 'tests/ancr-2713-team-contacts/',
  ciRuns: [
    { url: 'https://github.com/anchor-g/playwright-e2e/actions/runs/101', conclusion: 'failure', what: 'full run 1 of 3' },
    { url: 'https://evil.example/actions/runs/1', conclusion: 'success', what: 'not CI' },
    { url: 'https://github.com/anchor-g/playwright-e2e/actions/runs/102', conclusion: 'success', what: 'full run 2 of 3' },
  ],
  summary: '38 pass',
}

describe('the three jobs', () => {
  it('are their own kinds, in their own lane beside the dev test', () => {
    expect(E2E_KINDS).toEqual(['e2e-plan', 'e2e-run', 'e2e-ship'])
    expect(E2E_KINDS.every(isE2eKind)).toBe(true)
    expect(isE2eKind('devtest')).toBe(false)
    expect(e2eSubject(T)).not.toBe(T)
  })
  it('only ever start from your click', () => {
    expect(mayStartE2e('you')).toBe(true)
    expect(mayStartE2e('app')).toBe(false)
  })
  it('name the worktree after the ticket and the branch after the feature', () => {
    expect(e2eDirOf(T)).toBe('pr-review-work/e2e/ANCR-2713')
    expect(e2eSlug(T, 'Team members ↔ contacts sync!')).toBe('ancr-2713-team-members-contacts-sync')
    expect(e2eSlug(T, 'A very long title that keeps going on and on and on without any end at all')).toMatch(/^ancr-2713-[a-z0-9-]{1,40}$/)
    expect(e2eSlug(T, '')).toBe('ancr-2713')
  })
})

describe('what a click may ask for', () => {
  const start = { target: 'https://demo.anchor-hq.io', prs: 'anchor-g/mono#15001 anchor-g/mono#15002', machine: 'dev-vm', through: 'plan' }
  it('takes a clean start', () => expect(e2eInputProblem('e2e-plan', start)).toBeNull())
  it('refuses a target that is not https, a bad pull request or machine', () => {
    expect(e2eInputProblem('e2e-plan', { ...start, target: 'javascript:alert(1)' })).toMatch(/address/)
    expect(e2eInputProblem('e2e-plan', { ...start, target: 'http://demo.anchor-hq.io' })).toMatch(/address/)
    expect(e2eInputProblem('e2e-plan', { ...start, api: 'ftp://x' })).toMatch(/address/)
    expect(e2eInputProblem('e2e-plan', { ...start, prs: 'anchor-g/mono#1; rm -rf' })).toMatch(/pull request/)
    expect(e2eInputProblem('e2e-plan', { ...start, prs: '' })).toMatch(/pull request/)
    expect(e2eInputProblem('e2e-plan', { ...start, machine: '-oProxy' })).toMatch(/machine/)
    expect(e2eInputProblem('e2e-plan', { ...start, design: 'not a link' })).toMatch(/design/)
  })
  it('refuses a local stack: the tests run in CI, which cannot reach it', () => {
    expect(e2eInputProblem('e2e-plan', { ...start, target: 'http://localhost:3000' })).toMatch(/CI/)
    expect(e2eInputProblem('e2e-run', { ...start, withPlan: 'yes', api: 'http://127.0.0.1:8080' })).toMatch(/CI/)
  })
  it('a later job names the plan it goes on from', () => {
    expect(e2eInputProblem('e2e-run', { ...start, from: '' })).toMatch(/plan/)
    expect(e2eInputProblem('e2e-run', { ...start, from: 'j1' })).toBeNull()
    expect(e2eInputProblem('e2e-run', { ...start, withPlan: 'yes' })).toBeNull()
    expect(e2eInputProblem('e2e-ship', { ...start, from: 'j1' })).toBeNull()
  })
})

describe('the prompts', () => {
  const input = { target: 'https://demo.anchor-hq.io', why: 'all 8 PRs reached demo', prs: 'anchor-g/mono#15001 anchor-g/mono#15002', design: 'https://claude.ai/artifact/abc', dir: '/home/m/pr-review-work/e2e/ANCR-2713', branch: 'qa/ancr-2713-team-contacts', mediaDir: '~/pr-review-media/j1', skill: '/feature-e2e:feature-e2e' }
  const LIMITS = 'Never merge a pull request.'
  it('the plan stops at gate A and asks nothing mid-run', () => {
    const prompt = e2ePrompt('e2e-plan', T, input, LIMITS)
    expect(prompt).toContain('/feature-e2e:feature-e2e ANCR-2713 --plan-only')
    expect(prompt).toContain(input.dir)
    expect(prompt).toContain('#15001')
    expect(prompt).toContain('gh pr diff')
    expect(prompt).toMatch(/not origin\/main\.\.HEAD/i)
    expect(prompt).toContain('master')
    expect(prompt).toContain('https://claude.ai/artifact/abc')
    expect(prompt).toMatch(/never print/i)
    expect(prompt).toContain('"testids"')
    expect(prompt).toContain(LIMITS)
    expect(prompt).not.toMatch(/--from=/)
  })
  it('the plan opens no browser: no explore pass, selectors from the code and the registry, verified on the first CI run', () => {
    const prompt = e2ePrompt('e2e-plan', T, input, LIMITS)
    expect(prompt).not.toContain('xvfb')
    expect(prompt).toMatch(/skip the live explore pass \(Phase 5\.5\)/i)
    expect(prompt).toContain('tests/lib/selectors/')
    expect(prompt).toMatch(/testid enums/i)
    expect(prompt).toContain('from code, verified on the first CI run')
    expect(prompt).toMatch(/never run Playwright/i)
    expect(prompt).not.toContain('ANCHOR_PASSWORD')
  })
  it('a target that is not demo goes into the CI lane', () => {
    const prompt = e2ePrompt('e2e-run', T, { ...input, target: 'https://preview.example.com', api: 'https://api.preview.example.com' }, LIMITS)
    expect(prompt).toContain('BASE_URL: https://preview.example.com')
    expect(prompt).toContain('API_URL: https://api.preview.example.com')
    expect(prompt).toContain('--base-url=https://preview.example.com')
  })
  it('the run goes on from the specs with your answers, and stops at gate B', () => {
    const prompt = e2ePrompt('e2e-run', T, { ...input, answers: '1. Keep the notes' }, LIMITS)
    expect(prompt).toContain('--from=spec')
    expect(prompt).toContain('1. Keep the notes')
    expect(prompt).toContain(input.mediaDir)
    expect(prompt).toMatch(/do not file/i)
  })
  it('the run runs the suite only in CI: pushes its branch, at most 3 runs, reruns by grep, results downloaded', () => {
    const prompt = e2ePrompt('e2e-run', T, input, LIMITS)
    expect(prompt).toMatch(/never run Playwright/i)
    expect(prompt).toContain('git push -u origin qa/ancr-2713-team-contacts')
    expect(prompt).toContain('branches: [qa/ancr-2713-team-contacts]')
    expect(prompt).toContain('gh workflow run')
    expect(prompt).toContain('--ref qa/ancr-2713-team-contacts -f grep=')
    expect(prompt).toContain('gh run download')
    expect(prompt).toContain('~/pr-review-media/j1/ci/run-')
    expect(prompt).toContain('[step:ci] run N of 3')
    expect(prompt).toMatch(/draft[^.]*close it/i)
    expect(prompt).toContain('DEVTEST_VENDOR_EMAIL')
    expect(prompt).toContain('"ciRuns"')
    expect(prompt).not.toContain('xvfb')
  })
  it('through triage, the run plans first with gate A waived', () => {
    const prompt = e2ePrompt('e2e-run', T, { ...input, withPlan: 'yes' }, LIMITS)
    expect(prompt).not.toContain('--from=spec')
    expect(prompt).toMatch(/gate A is waived/i)
  })
  it('only the ship opens the draft, on the branch the run pushed, with the lane only when ticked', () => {
    const ship = e2ePrompt('e2e-ship', T, { ...input, pr: 'yes', ci: 'no', filed: 'TC-014 ANCR-9001', dropped: '' }, LIMITS)
    expect(ship).toContain('--from=ci')
    expect(ship).toMatch(/already pushed/i)
    expect(ship).toContain('gh pr create --draft')
    expect(ship).toMatch(/no CI lane/i)
    expect(ship).toMatch(/git rm/)
    expect(ship).toContain('ANCR-9001')
    expect(ship).toMatch(/never run gh secret/i)
    expect(ship).toMatch(/do not comment on/i)
    const lane = e2eShipLane(e2ePrompt('e2e-ship', T, { ...input, pr: 'yes', ci: 'yes' }, LIMITS))
    expect(lane).toMatch(/workflow_dispatch only/)
    const plan = e2ePrompt('e2e-plan', T, input, LIMITS)
    expect(plan).toMatch(/no push/i)
    expect(plan).not.toContain('gh pr create')
    const kept = e2ePrompt('e2e-ship', T, { ...input, pr: 'no' }, LIMITS)
    expect(kept).toMatch(/no pull request/i)
    expect(kept).not.toContain('gh pr create')
  })
})

const e2eShipLane = (prompt: string) => prompt.split('\n\n').find((part) => /CI lane/.test(part)) ?? ''

describe('reading the answers', () => {
  it('reads the plan, keeping only real questions and pull requests', () => {
    const plan = parseE2ePlan(PLAN)
    expect(plan?.cases).toBe(16)
    expect(plan?.suites[1]).toEqual({ name: 'Pending invitation protected', cases: 7, verified: false, blocked: 2 })
    expect(plan?.questions).toEqual(['Should a removed member keep its notes?'])
    expect(plan?.testids.map((ask) => ask.pr)).toEqual(['anchor-g/mono#15001', ''])
    expect(parseE2ePlan(null)).toBeNull()
  })
  it('reads the CI runs of the run, only from playwright-e2e, and the last one is the proof', () => {
    const run = parseE2eRun(RUN)
    expect(run?.ciRuns.map((entry) => entry.url)).toEqual(['https://github.com/anchor-g/playwright-e2e/actions/runs/101', 'https://github.com/anchor-g/playwright-e2e/actions/runs/102'])
    expect(run?.ciUrl).toBe('https://github.com/anchor-g/playwright-e2e/actions/runs/102')
    expect(parseE2eRun({ ...RUN, ciRuns: undefined })?.ciUrl).toBe('')
  })
  it('reads the run, and a picture outside the folder is dropped', () => {
    const run = parseE2eRun(RUN)
    expect(run?.bugs[0].media.map((media) => media.file)).toEqual(['tc-014.png'])
    expect(run?.cases[1].media.map((media) => media.file)).toEqual(['tc-014.png'])
    expect(run?.cases[1].verdict).toBe('product bug')
    expect(run?.flakyCases).toHaveLength(1)
  })
  it('a run that also planned carries its plan', () => expect(parseE2eRun({ ...RUN, ...PLAN })?.plan?.cases).toBe(16))
  it('reads the ship', () => {
    expect(parseE2eShip({ branch: 'qa/x', prUrl: 'https://github.com/anchor-g/playwright-e2e/pull/77', lane: '.github/workflows/x.yml', trigger: 'dispatch', runUrl: '', secrets: ['A'] })).toMatchObject({ prUrl: 'https://github.com/anchor-g/playwright-e2e/pull/77', trigger: 'dispatch', secrets: ['A'] })
  })
  it('says each in one line', () => {
    expect(e2eSummary(job({ kind: 'e2e-plan', result: PLAN }))).toBe('16 cases in 2 suites · 1 blocked · 1 question')
    expect(e2eSummary(job({ kind: 'e2e-run', result: RUN }))).toBe('38 pass · 1 product bug · 1 flaky')
    expect(e2eSummary(job({ kind: 'e2e-ship', result: { prUrl: 'https://github.com/anchor-g/playwright-e2e/pull/77', lane: '' } }))).toBe('draft pull request #77 in playwright-e2e')
    expect(e2eSummary(job({ kind: 'e2e-ship', result: { prUrl: '', branch: 'qa/x' } }))).toBe('on qa/x, pushed, no pull request')
  })
})

describe('where the flow stands', () => {
  it('has none until you start one', () => expect(e2eFlowOf([job({ kind: 'devtest', subject: T })], T)).toBeNull())
  it('waits at gate A after the plan, at gate B after the run, and is shipped after the ship', () => {
    const plan = job({ kind: 'e2e-plan', result: PLAN })
    expect(e2eFlowOf([plan], T)?.phase).toBe('gate-a')
    const run = job({ kind: 'e2e-run', result: RUN, input: { from: plan.id } })
    expect(e2eFlowOf([plan, run], T)).toMatchObject({ phase: 'gate-b', plan, run })
    const ship = job({ kind: 'e2e-ship', result: { prUrl: 'https://github.com/anchor-g/playwright-e2e/pull/77' } })
    expect(e2eFlowOf([plan, run, ship], T)).toMatchObject({ phase: 'shipped', ship })
  })
  it('a run through triage is its own plan', () => {
    const run = job({ kind: 'e2e-run', result: { ...RUN, ...PLAN }, input: { withPlan: 'yes' } })
    expect(e2eFlowOf([run], T)?.plan).toBeNull()
    expect(e2eFlowOf([run], T)?.phase).toBe('gate-b')
  })
  it('a working, failed or stopped job is the state', () => {
    expect(e2eFlowOf([job({ state: 'running', finishedAt: null, result: null })], T)?.phase).toBe('working')
    expect(e2eFlowOf([job({ state: 'queued', finishedAt: null, result: null })], T)?.phase).toBe('working')
    expect(e2eFlowOf([job({ state: 'failed', result: null })], T)?.phase).toBe('failed')
    expect(e2eFlowOf([job({ state: 'failed', result: null, stopped: true })], T)?.phase).toBe('stopped')
  })
  it('belongs to its project only', () => expect(e2eFlowOf([job({ ticket: 'ANCR-1' })], T)).toBeNull())
})

describe('the quiet offer after a green dev test', () => {
  const devtest = (result: Record<string, unknown>, over: Partial<Job> = {}) => job({ kind: 'devtest', subject: T, input: {}, result, ...over })
  const green = { passed: 14, failed: 0, cases: [], bugs: [], questions: [] }
  it('comes after a dev test of the whole feature that passed', () => expect(e2eOffered([devtest(green)], T)).toBe(true))
  it('not after one with bugs or failures, a scoped one, or one still running', () => {
    expect(e2eOffered([devtest({ ...green, failed: 1 })], T)).toBe(false)
    expect(e2eOffered([devtest({ ...green, bugs: [{ title: 'x' }] })], T)).toBe(false)
    expect(e2eOffered([devtest(green, { input: { scope: 'ANCR-1' } })], T)).toBe(false)
    expect(e2eOffered([devtest(green, { state: 'running', result: null })], T)).toBe(false)
  })
  it('goes once you started a suite after it', () => {
    const passed = devtest(green)
    expect(e2eOffered([passed, job({ kind: 'e2e-plan', state: 'failed', result: null, stopped: true })], T)).toBe(false)
  })
})

describe('the target', () => {
  const merged = [{ number: 1, merged: true }, { number: 2, merged: true }]
  it('is demo when the rollout check saw every PR there', () => expect(e2eTargetOf({ prs: merged, onDemo: [1, 2], testedAfterMerge: false })).toEqual({ known: true, url: 'https://demo.anchor-hq.io', why: 'all 2 PRs reached demo (rollout check)' }))
  it('is demo when the dev test ran there after the last merge', () => expect(e2eTargetOf({ prs: merged, onDemo: [], testedAfterMerge: true })).toMatchObject({ known: true, why: 'the dev test ran on demo after the last merge' }))
  it('is asked for otherwise', () => {
    expect(e2eTargetOf({ prs: [...merged, { number: 3, merged: false }], onDemo: [1, 2], testedAfterMerge: true }).known).toBe(false)
    expect(e2eTargetOf({ prs: merged, onDemo: [1], testedAfterMerge: false }).known).toBe(false)
    expect(e2eTargetOf({ prs: [], onDemo: [], testedAfterMerge: false }).known).toBe(false)
  })
})

describe('what goes outward, after your click', () => {
  it('a missing testid becomes one request for the feature PR', () => {
    const [ask] = parseE2ePlan(PLAN)?.testids ?? []
    const text = testidRequestText(ask, T)
    expect(text).toContain('data-testid')
    expect(text).toContain('Pending pill')
    expect(text).toContain('TeamMembersTestIds')
    expect(text).toContain('TC-011, TC-012')
  })
  it('a bug goes to the ticket job with its pictures', () => {
    const [bug] = parseE2eRun(RUN)?.bugs ?? []
    const request = e2eBugTicket(bug, 'job-1')
    expect(request.kind).toBe('ticket')
    expect(request.input.title).toBe('Resend keeps the old contact email')
    expect(request.input.area).toBe('unclear')
    expect(request.input.media).toContain('~/pr-review-media/job-1/tc-014.png')
    expect(request.input.media).toContain('tc-014-step-2.png')
    expect(request.input.detail).toContain('2/2')
    expect(request.input.detail).toContain('go/contacts/sync.go:40')
  })
  it('knows which bugs were filed', () => {
    const run = job({ kind: 'e2e-run', result: RUN })
    const ticket = job({ kind: 'ticket', subject: 'Resend keeps the old contact email', result: { id: 'ANCR-9001', url: 'https://linear.app/x/ANCR-9001' } })
    expect(filedBugsOf(run, [run, ticket])).toEqual([{ tc: 'TC-014', title: 'Resend keeps the old contact email', id: 'ANCR-9001', url: 'https://linear.app/x/ANCR-9001' }])
  })
  it('the comment on the ticket has the PR, the CI run and the bugs', () => {
    const body = shipComment({ branch: 'qa/x', prUrl: 'https://github.com/anchor-g/playwright-e2e/pull/77', lane: '.github/workflows/x.yml', trigger: 'dispatch', runUrl: '', secrets: [], summary: '' }, [{ tc: 'TC-014', title: 'Resend', id: 'ANCR-9001', url: 'https://linear.app/x' }], { cases: 42, passed: 38, ciUrl: 'https://github.com/anchor-g/playwright-e2e/actions/runs/102' })
    expect(body).toContain('https://github.com/anchor-g/playwright-e2e/pull/77')
    expect(body).toContain('Ran in CI: https://github.com/anchor-g/playwright-e2e/actions/runs/102')
    expect(body).toContain('ANCR-9001')
    expect(body).toContain('38 of 42')
  })
})

describe('the machine check', () => {
  const READY = { claude: true, plugin: 'qa-feature-e2e@dev-claude-plugins', namespace: 'feature-e2e', root: true, reach: true, gh: true, push: true, lanes: true }
  it('is ready with claude, the plugin, a writable folder, the repository and gh that can push there: no browser, no xvfb', () => expect(readinessOf(READY)).toEqual({ ready: true, problems: [], command: '/feature-e2e:feature-e2e' }))
  it('names each thing that is missing', () => {
    expect(readinessOf({ claude: false, plugin: null, namespace: null, root: false, reach: false, gh: false, push: false, lanes: false }).problems).toEqual(['claude is not installed', 'the qa-feature-e2e plugin is not installed', '~/pr-review-work/e2e is not writable', 'playwright-e2e cannot be reached', 'gh is not signed in'])
    expect(readinessOf({ ...READY, push: false }).problems).toEqual(['gh cannot push to anchor-g/playwright-e2e or run its workflows'])
    expect(readinessOf({ ...READY, lanes: false }).problems).toEqual(['git cannot push a workflow file to playwright-e2e: no ssh key for GitHub, and the gh token lacks the workflow scope'])
    expect(readinessOf(null)).toEqual({ ready: false, problems: ['the machine did not answer'], command: null })
  })
})

describe('which machine runs it', () => {
  const load = (id: string, load1: number) => ({ id, reachable: true, problems: [], cpus: 8, load1, freeMemBytes: 16 * 1024 ** 3, totalMemBytes: 32 * 1024 ** 3, freeDiskBytes: null, sessions: 0, checkedAt: '' })
  const loads = [load('dev-vm', 6), load('homebox', 1), load('anchor-mac', 3)]
  it("the project's machine when it is ready", () => expect(pickE2eMachine({ project: 'dev-vm', ready: ['dev-vm', 'homebox'], loads })).toBe('dev-vm'))
  it('else the least busy ready machine', () => expect(pickE2eMachine({ project: 'macbook', ready: ['dev-vm', 'anchor-mac'], loads })).toBe('anchor-mac'))
  it("the project's machine when none is ready, so its check says why", () => expect(pickE2eMachine({ project: 'macbook', ready: [], loads })).toBe('macbook'))
})
