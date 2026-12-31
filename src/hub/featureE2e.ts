import { bugOutcome, bugSubject, bugTicketText, type DevtestBug, type DevtestStep, type Media, parseDevtest, parseMedia, safeMediaFile, ticketRequest } from './devtest'
import type { Job } from './jobs'
import { type MachineLoad, recommendMachine } from './machinePick'
import { ownerName } from '../lib/owner'

// Feature E2E: the qa-feature-e2e skill as two jobs, each started only by the owner's click. The run plans, writes, opens the
// draft with every test case, runs in CI and stops at the results (gate B); the ship leaves the lasting CI file (gate C).
export const E2E_KINDS = ['e2e-run', 'e2e-ship'] as const
export type E2eKind = (typeof E2E_KINDS)[number]
export const isE2eKind = (kind: string): kind is E2eKind => (E2E_KINDS as readonly string[]).includes(kind)

// The guard every way into the job list passes: Autopilot, follow-ups and timers add jobs as 'app'.
export const mayStartE2e = (by: 'you' | 'app'): boolean => by === 'you'

export const E2E_COMMAND = '/feature-e2e:feature-e2e'
export const E2E_REMOTE = 'https://github.com/anchor-g/playwright-e2e.git'
export const E2E_REPO = 'anchor-g/playwright-e2e'
export const E2E_ROOT = 'pr-review-work/e2e'
export const DEMO_URL = 'https://demo.anchor-hq.io'

// Its own lane: the dev test of the same project runs under the ticket itself, so both can run at once.
export const e2eSubject = (ticket: string): string => `e2e:${ticket}`

export const e2eSlug = (ticket: string, title: string): string => {
  const words = title
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/, '')
  return [ticket.toLowerCase(), words].filter(Boolean).join('-')
}

const HTTPS = /^https:\/\/[A-Za-z0-9.-]+(:\d{1,5})?(\/[\w./%~-]*)?$/
const LOCAL = /^https?:\/\/(localhost|127\.0\.0\.1)([:/]|$)/
const isAddress = (value: string) => HTTPS.test(value) && !LOCAL.test(value)
const addressProblem = (value: string) => (LOCAL.test(value) ? 'The tests run in CI, which cannot reach your own machine. Give an https address.' : 'The target must be an https address')
const PR_REF = /^[\w.-]+\/[\w.-]+#\d{1,7}$/
const MACHINE = /^[A-Za-z0-9][\w.-]{0,39}$/
const JOB_ID = /^[\w-]{1,60}$/

export const prsOf = (text: string | undefined): string[] => (text ?? '').split(/[\s,]+/).filter(Boolean)

// What a click may ask for; null when it is fine. The server refuses the rest.
export const e2eInputProblem = (kind: E2eKind, input: Record<string, string>): string | null => {
  if (input.target !== undefined && !isAddress(input.target)) return addressProblem(input.target)
  const prs = prsOf(input.prs)
  if (prs.length === 0 || prs.length > 40 || !prs.every((pr) => PR_REF.test(pr))) return 'Name the pull requests of the feature as owner/repo#number'
  if (input.machine && !MACHINE.test(input.machine)) return 'Unknown machine'
  if ((kind === 'e2e-ship' || input.from !== undefined) && !JOB_ID.test(input.from ?? '')) return 'Name the run this goes on from'
  return null
}

const ENDING = (shape: string) => `Finish with one line of JSON and nothing after it:\n${shape}`

export const E2E_PLAN_SHAPE = () =>
  `{"plan": "dev-test-plans/ANCR-1234-slug.md", "suites": [{"name": "", "cases": 0, "verified": true, "blocked": 0}], "cases": 0, "fixtureGroups": 0, "fullRunMinutes": 0, "blocked": [{"tc": "TC-007", "why": "one line"}], "questions": ["one clarifying question per entry, for ${ownerName()} or product"], "testids": [{"element": "", "surface": "the screen it is on", "pr": "owner/repo#number of the feature pull request that renders it, or empty", "enum": "the testid enum of that surface, or empty", "tcs": ["TC-007"]}], "unverified": ["anything you could not verify live"], "summary": "one line"}`

export const E2E_RUN_SHAPE = () =>
  `{"passed": 0, "productBugs": 0, "testFixed": 0, "flaky": 0, "blocked": 0, "spec": "tests/ancr-1234-slug/", "prUrl": "https://github.com/anchor-g/playwright-e2e/pull/…, the draft with the tests", "cases": [{"id": "TC-001", "title": "one line", "verdict": "pass" | "product bug" | "test bug" | "env" | "flaky" | "spec question" | "blocked", "note": "one line for anything but a pass", "media": [{"file": "", "caption": ""}]}], "bugs": [{"tc": "TC-014", "title": "[E2E] what is wrong, in product terms", "summary": "one plain sentence", "steps": [{"text": "one human step with real values", "media": "file name of its screenshot, or empty"}], "expected": "", "source": "the AC line, design artboard or plan row it comes from", "actual": "", "reproduced": "2/2", "suspect": "mono path:line, one sentence, a suspicion", "rerun": "the command that reruns it alone", "media": [{"file": "", "caption": ""}]}], "flakyCases": [{"tc": "", "title": "", "note": ""}], "questions": ["spec questions for ${ownerName()} or product"], "ciRuns": [{"url": "https://github.com/anchor-g/playwright-e2e/actions/runs/…", "conclusion": "success" | "failure", "what": "full run 1 of 3, or TC-014 again"}], "summary": "one line"}`

export const E2E_SHIP_SHAPE =
  '{"branch": "qa/…", "prUrl": "", "lane": ".github/workflows/….yml or empty", "trigger": "push" | "dispatch" | "none", "runUrl": "the pull request\'s CI run, or empty", "secrets": ["a repo secret the lane needs that you could not confirm exists"], "summary": "one line"}'

const lines = (...parts: (string | false | undefined | null)[]) => parts.filter((part): part is string => typeof part === 'string' && part !== '').join('\n\n')

const isDemo = (url: string) => url.replace(/\/$/, '') === DEMO_URL

const targetRule = (input: Record<string, string>): string => {
  const url = input.target || DEMO_URL
  if (isDemo(url)) return `Target: demo (${DEMO_URL})${input.why ? `, known from the app: ${input.why}` : ''}. This answers the skill's question whether the feature is on demo: yes.`
  return `Target: ${url}, not demo. This answers the skill's question whether the feature is on demo: no. The CI lane runs the specs against it: set BASE_URL: ${url} in the env of its test step, and write new specs so they read BASE_URL. When the specs need an API address that is not demo's, put that into "questions". Record the target in the plan's Prerequisites.`
}

const NO_BROWSER =
  'No browser on this machine: the suite runs only in CI (GitHub Actions in anchor-g/playwright-e2e) on demo. Never run Playwright here (no npx playwright test, no npm test, no headed or explore pass, no codegen, no show-trace), and never open a browser or a browser tool. To check what you wrote, type-check it with cd "<E2E>" && npx tsc --noEmit. This also answers the skill\'s credentials question: no .env is needed here, and you never print, echo, copy or commit any credential.'

// The claude.ai link of a design opens only on a machine signed in to the account that may see it, so the app's saved copy goes along.
const designHandoff = (input: Record<string, string>): string =>
  input.designDir
    ? `Design handoff: the app read it for you${input.designReadAt ? ` on ${input.designReadAt.slice(0, 10)}` : ''}. Its boards are saved as files on this machine in ${input.designDir}: ${input.designFiles}. Read them there and take the expected texts and states from them. Do not open the claude.ai link: this machine may be signed in to another Claude account, where it answers "not found". Never ask for another link. Where the ticket and a board differ, the ticket wins; put all such differences into one entry of "questions".`
    : 'Design handoff: the app has no saved copy of one. Find it on the ticket and its parent as the skill says and read it with your claude.ai artifact tools; when there is none, or it cannot be read, put that into "questions" and go on from the ticket.'

const preamble = (ticket: string, input: Record<string, string>, args: string): string =>
  lines(
    `Run the feature-e2e skill for project ${ticket}: ${input.skill || E2E_COMMAND} ${ticket}${args}${input.target && !isDemo(input.target) ? ` --base-url=${input.target}` : ''}`,
    `${ownerName()} runs it from the Software Factory app, headless: nobody can answer a question while you work, and the run would end if you asked one. The app answers the skill's questions below. Everything else the skill would ask goes into the JSON at the end instead, and you go on.`,
    `E2E: the playwright-e2e worktree at ${input.dir} (ANCHOR_E2E_DIR is set to it). The app made it from origin/main, on branch ${input.branch}, which is the skill's dev-mode branch: do not create or switch branches, do not clone, and never touch any other clone of playwright-e2e on this machine. Run every command there as cd "${input.dir}" && …`,
    `Mode: dev mode, no QAUT issue. MONO is the current directory. Read it only: never edit, commit, stash or push anything in it. A missing data-testid is never added by you: put it into "testids" in your JSON, and the app asks for it on the feature's pull request after ${ownerName()} says so.`,
    NO_BROWSER,
    targetRule(input),
    `Code to read: the project's pull requests ${prsOf(input.prs).join(', ')}. Read each with gh pr view <number> -R <owner/repo> and gh pr diff <number> -R <owner/repo>. Not origin/main..HEAD or any diff of this checkout: it is not the feature branch, and mono's default branch is master.`,
    designHandoff(input),
    'Linear and Slack: read only. Never create or change a ticket, comment, attachment or message, and never run gh secret.',
  )

const NO_EXPLORE =
  'Skip the live explore pass (Phase 5.5): there is no browser here. Build every selector from what is written down instead: the ticket, the design handoff, the project\'s pull requests and their diffs, the testid enums in mono (grep for the data-testid and the TestIds enum of each surface) and the shared selector registry tests/lib/selectors/ in the E2E worktree, registry first. Write the plan\'s selectors section as "## Selectors (from code, verified on the first CI run)", mark every selector there "from code, verified on the first CI run", answer "verified": false for each suite, and list in "unverified" what the code leaves open.'

const ciLane = (input: Record<string, string>): string => {
  const branch = input.branch ?? 'qa/…'
  return `CI lane for this run: write .github/workflows/<suite dir name>.yml on the branch per ci.md (copy a recent lane: the Playwright container, npm ci, the qa-metrics step, the failure summary), but with on: push: branches: [${branch}] and paths: [the suite folder and the lane file], plus workflow_dispatch with a "grep" input passed as -g through the env as the lanes on devtest/ branches do. Upload test-results/ (results.json, screenshots, videos, traces) and the HTML report as artifacts with if: always(). Sign in with the standing repo secrets: DEVTEST_VENDOR_EMAIL and DEVTEST_VENDOR_PASSWORD (as ANCHOR_EMAIL and ANCHOR_PASSWORD when the specs read those) and DEVTEST_MEMBER_EMAIL and DEVTEST_MEMBER_PASSWORD; clients sign in with their emailed code as the existing specs do. Never create, change or ask for repo secrets; a case that needs any other account is "blocked" with the reason.`
}

const ciLoop = (input: Record<string, string>): string => {
  const branch = input.branch ?? 'qa/…'
  const media = input.mediaDir ?? '~/pr-review-media/run'
  return lines(
    `Run it in CI: commit, then git push -u origin ${branch} (that branch only, never main or master, never with force). The push starts the lane; find its run with gh run list -R ${E2E_REPO} --branch ${branch} --workflow <lane file> and follow it with gh run watch <id> -R ${E2E_REPO} --exit-status. Once a push has run the lane, rerun it with gh workflow run <lane file> -R ${E2E_REPO} --ref ${branch} -f grep="<pattern>", or gh run rerun <id> -R ${E2E_REPO} --failed. Never delete the branch.`,
    `The draft pull request: open it right after that first push, before you wait for the CI run, so ${ownerName()} can read the tests while they run. First look for one that is open already with gh pr list -R ${E2E_REPO} --head ${branch} --state open, and keep that one. Otherwise gh pr create --draft -R ${E2E_REPO} --base main --head ${branch} --body-file <file outside the worktree>. Its body says in one or two sentences what the feature does, then has a table of every test case of the plan (its id, what it checks in plain words, its suite, and for a blocked one why it cannot run), then says that the results are under "Current Test Status" in the plan file. Then write the line "[step:pr] #<its number>" and put its link into "prUrl". Open no other pull request, never close it, never merge it and never mark it ready.`,
    `After each run download its results with gh run download <id> -R ${E2E_REPO} -D ${media}/ci/run-N (results.json, screenshots, traces, videos) and triage from those files only: test-results/results.json for the verdicts, the screenshot, video and trace of each failure.`,
    'At most 3 CI runs that fail because of the test itself (a locator, a timing, the setup), not the product: fix the spec, commit, push, and the push runs it again. After each full run write a line "[step:ci] run N of 3: passed" or "[step:ci] run N of 3: failed at <step>". After the third such failure stop and say in the summary at which step the test fails. Confirm a product bug or a flaky case in CI too, never here: rerun the one case with -f grep="TC-0xx" (twice for a bug, so "reproduced" reads 2/2).',
    'After the last CI run write the verdict of every case into the "Current Test Status" of the plan file, commit and push it: the pull request shows it, and a push of the plan alone starts no CI run.',
    `Put every CI run you started into "ciRuns" with its link, its conclusion and what it ran: the app shows the last one at gate B as the proof that the suite ran in CI.`,
  )
}

const pictures = (dir: string) =>
  `Pictures for the app: copy the screenshot of every failed case, and its video when it has one, from the downloaded CI results into ${dir} itself (not a subfolder), plus any screenshot a bug's steps need. Short file names such as tc-014.png; keep each video under 20 MB. Name them in the JSON by file name only.`

export const e2ePrompt = (kind: E2eKind, ticket: string, input: Record<string, string>, limits: string): string => {
  if (kind === 'e2e-run')
    return lines(
      preamble(ticket, input, ''),
      `Gate A is waived: ${ownerName()} reads the plan with the results. Plan (Phases 0 and 1): the clarifying questions of Phase 1 step 3 are not asked; put each into "questions", mark the cases that hang on it open-question, and go on. Then write the specs and run and triage them in CI (Phases 2 and 3).`,
      NO_EXPLORE,
      input.answers ? `This is a run again: ${ownerName()} answered questions of the last run. The answers bind the plan and the specs: update the plan file and the specs to follow them, drop those questions, and run the suite in CI again.\n${input.answers}` : '',
      'The selectors come from the code, so the first CI run is what verifies them: a selector that fails there is a test bug to fix, not a product bug. Mark the plan\'s selectors verified once a CI run passed them.',
      ciLane(input),
      ciLoop(input),
      `Stop at gate B: do not file anything in Linear and do not report bugs anywhere. Every product bug comes back as a draft in "bugs"; ${ownerName()} files, edits or drops each one in the app. A spec question goes into "questions".`,
      pictures(input.mediaDir ?? '~/pr-review-media/run'),
      `Commit on the branch (one commit per logical step, test(ancr-…): …) and push only that branch. Open no other pull request than the draft: the app shows your JSON as the gate B card and ${ownerName()} decides in the app.`,
      `Because this run also planned, put every field of the plan into the same JSON as well, its "questions" and the run's in one list: ${E2E_PLAN_SHAPE()}`,
      limits,
      ENDING(E2E_RUN_SHAPE()),
    )
  const pr = input.pr !== 'no'
  return lines(
    preamble(ticket, input, ' --from=ci'),
    `Gate B is done in the app. ${input.filed ? `${ownerName()} filed these bugs (TC, ticket): ${input.filed}. Put each ticket into its test's issue annotation and the plan's Confirmed Product Bugs table.` : 'No bug was filed.'}${input.dropped ? ` Dropped by ${ownerName()}, not to be raised again: ${input.dropped}.` : ''} Update the plan's Current Test Status.`,
    `The branch ${input.branch} is already pushed: the run job ran the suite in CI from it, with a lane that runs on pushes to that branch. Run no test here and start no CI run yourself.${input.ciUrl ? ` Its last CI run: ${input.ciUrl}.` : ''}`,
    input.ci === 'yes'
      ? `CI lane: ${ownerName()} wants one. Turn the lane on the branch into the lasting one per Phase 5 (ci.md): drop its push trigger on the qa branch; workflow_dispatch only, never a push, pull_request or schedule trigger and never a paths list, whatever the suite does (CLAUDE.md of playwright-e2e, "CI lanes", wins when it says otherwise). Keep the grep input, and give a suite on a shared vendor that vendor's concurrency group. Then add the feature's one happy path to tests/sanity/ with its test case file as Phase 5 says, when a case meets all its criteria; the pull request's own sanity run proves it. When none does, add nothing and write why in the plan. Use only repo secrets that already exist: never run gh secret, and list any secret the lane needs that you could not confirm in "secrets".`
      : `CI lane: ${ownerName()} does not want one now, so leave no CI lane: remove the lane file the run used with git rm and commit that, and answer "lane": "".`,
    input.prUrl
      ? `The draft pull request is already open: ${input.prUrl}. Commit what is left and push ${input.branch} again (that branch only, never main or master, never with force). Open no other pull request, and answer "prUrl" with this one. When it is merged or closed already, push nothing and say so in the summary. When a CI run of its own starts from the push, put its link in "runUrl". Then stop.`
      : pr
      ? `Gate C is answered yes. Commit what is left, push ${input.branch} again (that branch only, never main or master, never with force), and open the pull request as a draft against main in ${E2E_REPO} with gh pr create --draft, the triage table and the link of the CI run in its body. When its own pull_request CI starts, put its run link in "runUrl". Then stop.`
      : `Gate C: ${ownerName()} wants no pull request. Commit what is left and push ${input.branch} again (that branch only, never main or master, never with force). Open no pull request.`,
    `Do not comment on ${ticket} or any ticket: the app does that from your answer. Never run gh secret, never merge, never mark a pull request ready.`,
    limits,
    ENDING(E2E_SHIP_SHAPE),
  )
}

const text = (value: unknown): string => (typeof value === 'string' ? value.trim() : '')
const count = (value: unknown): number => (typeof value === 'number' && Number.isFinite(value) && value >= 0 ? Math.round(value) : 0)
const list = (value: unknown): Record<string, unknown>[] => (Array.isArray(value) ? value.filter((entry): entry is Record<string, unknown> => typeof entry === 'object' && entry !== null) : [])
const texts = (value: unknown): string[] => (Array.isArray(value) ? value.map(text).filter(Boolean) : [])

export interface E2eSuite {
  name: string
  cases: number
  verified: boolean
  blocked: number
}

export interface TestidAsk {
  element: string
  surface: string
  pr: string
  enumName: string
  tcs: string[]
}

export interface E2ePlan {
  plan: string
  suites: E2eSuite[]
  cases: number
  fixtureGroups: number
  fullRunMinutes: number
  blocked: { tc: string; why: string }[]
  questions: string[]
  testids: TestidAsk[]
  unverified: string[]
  summary: string
}

const PLAN_FILE = /^dev-test-plans\/[\w.-]+\.md$/

export const parseE2ePlan = (result: Record<string, unknown> | null): E2ePlan | null => {
  if (!result) return null
  const suites = list(result.suites).map((suite) => ({ name: text(suite.name), cases: count(suite.cases), verified: suite.verified === true, blocked: count(suite.blocked) }))
  return {
    plan: PLAN_FILE.test(text(result.plan)) ? text(result.plan) : '',
    suites,
    cases: count(result.cases) || suites.reduce((sum, suite) => sum + suite.cases, 0),
    fixtureGroups: count(result.fixtureGroups),
    fullRunMinutes: count(result.fullRunMinutes),
    blocked: list(result.blocked).map((entry) => ({ tc: text(entry.tc), why: text(entry.why) })).filter((entry) => entry.tc),
    questions: texts(result.questions),
    testids: list(result.testids)
      .map((entry) => ({ element: text(entry.element), surface: text(entry.surface), pr: PR_REF.test(text(entry.pr)) ? text(entry.pr) : '', enumName: text(entry.enum), tcs: texts(entry.tcs) }))
      .filter((entry) => entry.element),
    unverified: texts(result.unverified),
    summary: text(result.summary),
  }
}

export const VERDICTS = ['pass', 'product bug', 'test bug', 'env', 'flaky', 'spec question', 'blocked'] as const
export type Verdict = (typeof VERDICTS)[number]

export interface E2eCase {
  id: string
  title: string
  verdict: Verdict
  note: string
  media: Media[]
}

export interface E2eBug {
  tc: string
  title: string
  summary: string
  steps: DevtestStep[]
  expected: string
  source: string
  actual: string
  reproduced: string
  suspect: string
  rerun: string
  media: Media[]
}

export interface E2eRun {
  /** The draft the run opened, with every test. Empty: a run from before the app asked for one. */
  prUrl: string
  passed: number
  productBugs: number
  testFixed: number
  flaky: number
  blocked: number
  spec: string
  cases: E2eCase[]
  bugs: E2eBug[]
  flakyCases: { tc: string; title: string; note: string }[]
  questions: string[]
  summary: string
  plan: E2ePlan | null
  ciRuns: CiRun[]
  /** The last CI run: the proof the suite ran in CI. */
  ciUrl: string
}

export interface CiRun {
  url: string
  conclusion: string
  what: string
}

const E2E_PR = /^https:\/\/github\.com\/anchor-g\/playwright-e2e\/pull\/\d+$/
const RUN_URL = /^https:\/\/github\.com\/anchor-g\/playwright-e2e\/actions\/runs\/\d+/

const ciRunsOf = (value: unknown): CiRun[] => list(value).map((entry) => ({ url: text(entry.url), conclusion: text(entry.conclusion), what: text(entry.what) })).filter((entry) => RUN_URL.test(entry.url))

const verdictOf = (value: unknown): Verdict => VERDICTS.find((verdict) => verdict === value) ?? 'blocked'

export const parseE2eRun = (result: Record<string, unknown> | null): E2eRun | null => {
  if (!result) return null
  const cases = list(result.cases).map((entry, position) => ({ id: text(entry.id) || `TC-${String(position + 1).padStart(3, '0')}`, title: text(entry.title), verdict: verdictOf(entry.verdict), note: text(entry.note), media: parseMedia(entry.media) }))
  const bugs = list(result.bugs)
    .filter((entry) => text(entry.title))
    .map((entry) => ({
      tc: text(entry.tc),
      title: text(entry.title),
      summary: text(entry.summary),
      steps: list(entry.steps).flatMap((step) => (text(step.text) ? [{ text: text(step.text), media: safeMediaFile(text(step.media)) }] : [])),
      expected: text(entry.expected),
      source: text(entry.source),
      actual: text(entry.actual),
      reproduced: text(entry.reproduced),
      suspect: text(entry.suspect),
      rerun: text(entry.rerun),
      media: parseMedia(entry.media),
    }))
  const verdicts = (verdict: Verdict) => cases.filter((entry) => entry.verdict === verdict).length
  const ciRuns = ciRunsOf(result.ciRuns)
  return {
    prUrl: E2E_PR.test(text(result.prUrl)) ? text(result.prUrl) : '',
    passed: typeof result.passed === 'number' ? count(result.passed) : verdicts('pass'),
    productBugs: typeof result.productBugs === 'number' ? count(result.productBugs) : bugs.length,
    testFixed: count(result.testFixed),
    flaky: typeof result.flaky === 'number' ? count(result.flaky) : verdicts('flaky'),
    blocked: count(result.blocked),
    spec: text(result.spec),
    cases,
    bugs,
    flakyCases: list(result.flakyCases).map((entry) => ({ tc: text(entry.tc), title: text(entry.title), note: text(entry.note) })).filter((entry) => entry.tc || entry.title),
    questions: texts(result.questions),
    summary: text(result.summary),
    plan: parseE2ePlan(result),
    ciRuns,
    ciUrl: ciRuns.at(-1)?.url ?? '',
  }
}

export interface E2eShip {
  branch: string
  prUrl: string
  lane: string
  trigger: 'push' | 'dispatch' | 'none'
  runUrl: string
  secrets: string[]
  summary: string
}

export const parseE2eShip = (result: Record<string, unknown> | null): E2eShip | null => {
  if (!result) return null
  const trigger = result.trigger === 'push' || result.trigger === 'dispatch' ? result.trigger : 'none'
  return { branch: text(result.branch), prUrl: E2E_PR.test(text(result.prUrl)) ? text(result.prUrl) : '', lane: /^\.github\/workflows\/[\w.-]+\.ya?ml$/.test(text(result.lane)) ? text(result.lane) : '', trigger, runUrl: RUN_URL.test(text(result.runUrl)) ? text(result.runUrl) : '', secrets: texts(result.secrets), summary: text(result.summary) }
}

const plural = (amount: number, word: string) => `${amount} ${word}${amount === 1 ? '' : 's'}`

export const prNumberOf = (url: string): string => /\/pull\/(\d+)$/.exec(url)?.[1] ?? ''

// The draft with the tests: from the answer, or from the step the run wrote when it opened it.
export const e2ePrOf = (job: { result: Job['result']; reached?: Job['reached']; steps?: readonly { key: string; note: string }[] | null }): string => {
  const said = parseE2eRun(job.result)?.prUrl
  if (said) return said
  const note = job.reached?.pr ?? job.steps?.find((step) => step.key === 'pr')?.note ?? ''
  const number = /(?:#|\/pull\/)(\d+)/.exec(note)?.[1]
  return number ? `https://github.com/${E2E_REPO}/pull/${number}` : ''
}

export const e2eSummary = (job: Pick<Job, 'kind' | 'result'>): string => {
  if (job.kind === 'e2e-run') {
    const run = parseE2eRun(job.result)
    return run ? [`${run.passed} pass`, plural(run.productBugs, 'product bug'), `${run.flaky} flaky`].join(' · ') : 'finished, but the app could not read the answer. Open it'
  }
  const ship = parseE2eShip(job.result)
  if (!ship) return 'finished, but the app could not read the answer. Open it'
  return ship.prUrl ? `draft pull request #${prNumberOf(ship.prUrl)} in playwright-e2e${ship.lane ? ' · with a CI lane' : ''}` : `on ${ship.branch || 'its branch'}, pushed, no pull request`
}

type FlowJob = Pick<Job, 'id' | 'ticket' | 'kind' | 'state' | 'stopped' | 'result' | 'input' | 'createdAt' | 'finishedAt' | 'seen'>

export type E2ePhase = 'working' | 'failed' | 'stopped' | 'gate-b' | 'shipped'

export interface E2eFlow<J extends FlowJob> {
  phase: E2ePhase
  job: J
  run: J | null
  ship: J | null
}

const lastDone = <J extends FlowJob>(jobs: readonly J[], kind: E2eKind): J | null => jobs.findLast((job) => job.kind === kind && job.state === 'done' && !job.stopped) ?? null

// The last job of the project's suite decides where it stands; the cards read the last finished job of each kind.
export const e2eFlowOf = <J extends FlowJob>(all: readonly J[], ticket: string): E2eFlow<J> | null => {
  const jobs = all.filter((job) => job.ticket === ticket && isE2eKind(job.kind))
  const job = jobs.at(-1)
  if (!job) return null
  const parts = { job, run: lastDone(jobs, 'e2e-run'), ship: lastDone(jobs, 'e2e-ship') }
  if (job.state === 'queued' || job.state === 'running') return { phase: 'working', ...parts }
  if (job.stopped) return { phase: 'stopped', ...parts }
  if (job.state === 'failed') return { phase: 'failed', ...parts }
  return { phase: job.kind === 'e2e-run' ? 'gate-b' : 'shipped', ...parts }
}

// After a green dev test of the whole feature, until a suite was started after it.
export const e2eOffered = (jobs: readonly FlowJob[], ticket: string): boolean => {
  const devtest = jobs.findLast((job) => job.ticket === ticket && job.kind === 'devtest' && !job.input.scope && !job.stopped)
  if (devtest?.state !== 'done') return false
  const report = parseDevtest(devtest.result)
  if (!report || report.failed > 0 || report.bugs.length > 0 || report.passed === 0) return false
  return !jobs.some((job) => job.ticket === ticket && isE2eKind(job.kind) && job.createdAt >= (devtest.finishedAt ?? devtest.createdAt))
}

export interface E2eTarget {
  known: boolean
  url: string
  why: string
}

export const e2eTargetOf = ({ prs, onDemo, testedAfterMerge }: { prs: readonly { number: number; merged: boolean }[]; onDemo: readonly number[]; testedAfterMerge: boolean }): E2eTarget => {
  const merged = prs.length > 0 && prs.every((pr) => pr.merged)
  if (merged && prs.every((pr) => onDemo.includes(pr.number))) return { known: true, url: DEMO_URL, why: `all ${plural(prs.length, 'PR')} are on demo` }
  if (merged && testedAfterMerge) return { known: true, url: DEMO_URL, why: 'the test on demo ran after the last merge' }
  return { known: false, url: DEMO_URL, why: merged ? 'the app does not know whether every PR reached demo' : 'not every PR is merged' }
}

// The Run button needs you only for what the app cannot fill in: an address when it does not know the feature is on demo,
// and why no machine is ready. null: it starts at once.
export interface E2eStartNeeds {
  target: string | null
  machine: string | null
}

// The readiness of the machine the run would get, or why it could not be checked.
export const e2eMachineNeed = (readiness: (E2eReadiness & { machine: string }) | string): string | null => (typeof readiness === 'string' ? readiness : readiness.ready ? null : `${readiness.machine}: ${readiness.problems.join(', ')}`)

export const e2eStartNeeds = ({ target, readiness }: { target: E2eTarget; readiness: (E2eReadiness & { machine: string }) | string }): E2eStartNeeds | null => {
  const machine = e2eMachineNeed(readiness)
  return target.known && machine === null ? null : { target: target.known ? null : target.why, machine }
}

export const e2eStartInput = ({ target, url, prs }: { target: E2eTarget; url: string; prs: readonly string[] }): Record<string, string> => ({
  target: target.known ? target.url : url.trim(),
  why: target.known ? target.why : `given by ${ownerName()}`,
  prs: prs.join(' '),
})

export const testidRequestText = (ask: TestidAsk, ticket: string): string =>
  [
    `Please add a data-testid for "${ask.element}"${ask.surface ? ` on ${ask.surface}` : ''}${ask.enumName ? `, in ${ask.enumName}` : ''}, with a test for it.`,
    `The ${ticket} E2E suite has no stable handle for it${ask.tcs.length > 0 ? `, so ${ask.tcs.join(', ')} ${ask.tcs.length === 1 ? 'is' : 'are'} blocked` : ''}.`,
  ].join(' ')

export const e2eBugAsDevtest = (bug: E2eBug): DevtestBug => ({
  title: bug.title,
  summary: bug.summary,
  area: 'unclear',
  sure: true,
  steps: bug.steps,
  today: '',
  expected: [bug.expected, bug.source ? `(source: ${bug.source})` : ''].filter(Boolean).join(' '),
  actual: bug.actual,
  why: '',
  dev: [bug.tc && `Found by the feature E2E suite, ${bug.tc}.`, bug.reproduced && `Reproduced ${bug.reproduced} in isolation.`, bug.rerun && `Rerun: \`${bug.rerun}\``, bug.suspect && `Suspected cause (a suspicion, not a diagnosis): ${bug.suspect}`].filter(Boolean).join('\n'),
  media: bug.media,
})

// With then 'fix' the Ticket + fix chain (Autopilot's ticket-fix) starts the fix once the ticket exists.
export const e2eBugTicket = (bug: E2eBug, jobId: string, then?: 'fix') => ticketRequest(e2eBugAsDevtest(bug), then, jobId)

// The fix job the chain starts, for a bug that was filed without one.
export const e2eFixRequest = (ticket: string, bug: E2eBug) => ({ kind: 'fix' as const, subject: ticket, input: { bug: ticket, context: bugTicketText(e2eBugAsDevtest(bug)) } })

export type E2eFix = { state: 'none' } | { state: 'starting' } | { state: 'fixing' } | { state: 'pr' | 'merged'; number: number; href: string } | { state: 'failed'; why: string }

export type E2eBugView = { state: 'open'; failure: string } | { state: 'filing'; fix: boolean } | { state: 'dropped' } | { state: 'filed'; id: string; url: string; fix: E2eFix }

type BugJob = Pick<Job, 'kind' | 'subject' | 'state' | 'input' | 'result' | 'finishedAt'> & { stopped?: boolean; summary?: string }

const CHAIN_MS = 2 * 60_000
const FIX_PR = /github\.com\/([\w.-]+\/[\w.-]+)\/pull\/(\d+)/

const fixOf = (ticket: BugJob, id: string, jobs: readonly BugJob[], merged: readonly number[], now: number): E2eFix => {
  const fix = jobs.findLast((job) => job.kind === 'fix' && job.subject === id)
  if (!fix || fix.stopped) return !fix && ticket.input.then === 'fix' && now - Date.parse(ticket.finishedAt ?? '') < CHAIN_MS ? { state: 'starting' } : { state: 'none' }
  if (fix.state === 'queued' || fix.state === 'running') return { state: 'fixing' }
  if (fix.state === 'failed') return { state: 'failed', why: fix.summary ?? 'Claude could not finish the fix' }
  const pr = FIX_PR.exec(text(fix.result?.prUrl))
  if (!pr) return { state: 'failed', why: 'Claude opened no pull request for the fix' }
  const number = Number(pr[2])
  return { state: merged.includes(number) ? 'merged' : 'pr', number, href: `?pr=${encodeURIComponent(`${pr[1]}#${number}`)}` }
}

export const e2eBugView = ({ title, dismissed, jobs, merged, now }: { title: string; dismissed: readonly string[]; jobs: readonly BugJob[]; merged: readonly number[]; now: number }): E2eBugView => {
  if (dismissed.includes(title)) return { state: 'dropped' }
  const ticket = jobs.findLast((job) => job.kind === 'ticket' && job.subject === bugSubject(title))
  if (!ticket) return { state: 'open', failure: '' }
  if (ticket.state === 'queued' || ticket.state === 'running') return { state: 'filing', fix: ticket.input.then === 'fix' }
  if (ticket.state === 'failed') return { state: 'open', failure: ticket.summary ?? 'The ticket could not be created' }
  const id = text(ticket.result?.id)
  if (!id) return { state: 'open', failure: 'Claude did not say which ticket it created' }
  return { state: 'filed', id, url: text(ticket.result?.url), fix: fixOf(ticket, id, jobs, merged, now) }
}

export interface FiledBug {
  tc: string
  title: string
  id: string
  url: string
}

export const filedBugsOf = (run: Pick<Job, 'result' | 'dismissed'>, jobs: Parameters<typeof bugOutcome>[2]): FiledBug[] =>
  (parseE2eRun(run.result)?.bugs ?? []).flatMap((bug) => {
    const outcome = bugOutcome(bug.title, run.dismissed ?? [], jobs)
    return outcome.state === 'created' ? [{ tc: bug.tc, title: bug.title, id: outcome.id, url: outcome.url }] : []
  })

export const shipComment = (ship: E2eShip, filed: readonly FiledBug[], counts: { cases: number; passed: number; ciUrl: string }): string =>
  [
    `Feature E2E suite: ${ship.prUrl || ship.branch} (draft, playwright-e2e)${counts.cases > 0 ? ` · ${counts.passed} of ${counts.cases} cases pass` : ''}.`,
    counts.ciUrl ? `Ran in CI: ${counts.ciUrl}` : '',
    ship.lane ? `CI lane: ${ship.lane}${ship.trigger === 'dispatch' ? ' (run by dispatch only: it changes shared demo data)' : ''}.` : '',
    filed.length > 0 ? `Bugs it found:\n${filed.map((bug) => `- ${bug.id} ${bug.title}${bug.url ? ` (${bug.url})` : ''}`).join('\n')}` : 'It found no product bug.',
  ]
    .filter(Boolean)
    .join('\n\n')

export const shipRequest = (subject: string, body: string) => ({ kind: 'comment' as const, subject, input: { body } })

export interface ReadinessAnswer {
  claude: boolean
  plugin: string | null
  namespace: string | null
  root: boolean
  reach: boolean
  /** gh is signed in on the machine. */
  gh: boolean
  /** gh may push to playwright-e2e, which also lets it run its workflows. */
  push: boolean
  /** git may push a lane file: over ssh, or over https with a gh token that has the workflow scope. */
  lanes: boolean
}

export interface E2eReadiness {
  ready: boolean
  problems: string[]
  command: string | null
}

export const readinessOf = (answer: ReadinessAnswer | null): E2eReadiness => {
  if (!answer) return { ready: false, problems: ['the machine did not answer'], command: null }
  const problems = [
    !answer.claude && 'claude is not installed',
    !answer.plugin && 'the qa-feature-e2e plugin is not installed',
    !answer.root && `~/${E2E_ROOT} is not writable`,
    !answer.reach && 'playwright-e2e cannot be reached',
    !answer.gh ? 'gh is not signed in' : !answer.push && `gh cannot push to ${E2E_REPO} or run its workflows`,
    answer.reach && answer.gh && answer.push && !answer.lanes && 'git cannot push a workflow file to playwright-e2e: no ssh key for GitHub, and the gh token lacks the workflow scope',
  ].filter((problem): problem is string => typeof problem === 'string')
  const namespace = answer.namespace && /^[\w-]{1,60}$/.test(answer.namespace) ? answer.namespace : answer.plugin ? 'feature-e2e' : null
  return { ready: problems.length === 0, problems, command: namespace ? `/${namespace}:feature-e2e` : null }
}

// Like the other jobs: the project's machine when it is ready, else the least busy ready one.
export const pickE2eMachine = ({ project, ready, loads }: { project: string; ready: readonly string[]; loads: readonly MachineLoad[] }): string => {
  if (ready.includes(project)) return project
  return recommendMachine(loads.filter((load) => ready.includes(load.id))) ?? ready[0] ?? project
}
