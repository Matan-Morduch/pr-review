export type FixStepId = 'pr' | 'demo' | 'devtest' | 'ticket'
export type FixStepStatus = 'done' | 'now' | 'problem' | 'todo'

export interface FixFacts {
  ticket: string
  pr: { number: number; state: 'open' | 'closed' | 'merged'; draft: boolean; url: string } | null
  rollout: { state: 'waiting' | 'on-demo' | 'blocked' | 'gave-up'; note: string; checks: number } | null
  devTests: { state: 'queued' | 'running' | 'done' | 'failed'; fixed: boolean | null; detail: string; cases: DevTestCase[] }[]
  ticketState: { name: string; type: string } | null
  watched: boolean
  queue?: FixQueue | null
  retry: FixRetry
  earlier: EarlierFix | null
  escalation?: boolean
  moveTo?: 'Ready for QA' | 'Done'
}

export interface FixQueue {
  stopped: boolean
  note: string
}

export type FixRetry = 'none' | 'running' | 'stopped'

export interface EarlierFix {
  number: number
  cases: DevTestCase[]
  report: string
}

export interface FixAttemptJob {
  kind: string
  state: string
  createdAt: string
  input: Record<string, string>
  result: Record<string, unknown> | null
}

export interface DevTestCase {
  title: string
  passed: boolean
  note: string
}

export interface FixStep {
  id: FixStepId
  label: string
  status: FixStepStatus
  note: string
}

export type FixTurn = 'you' | 'app' | 'qa' | 'done'

export interface FixProgress {
  turn: FixTurn
  steps: FixStep[]
  pr: { number: number; url: string } | null
  earlier: string
  history: EarlierFix | null
  now: string
  next: string
  cases: DevTestCase[]
  casesOf: number | null
  report: string
  canWatch: boolean
  canRefix: boolean
  escalation: boolean
  moveTo: 'Ready for QA' | 'Done'
}

export const prNumberOfUrl = (value: unknown): number | null => {
  const match = typeof value === 'string' ? /\/pull\/(\d+)/.exec(value) : null
  return match ? Number(match[1]) : null
}

const lastTestOf = (number: number, jobs: FixAttemptJob[]) => jobs.filter((job) => job.kind === 'verify' && job.input.pr === String(number)).at(-1)

const fixesAfter = (test: FixAttemptJob, jobs: FixAttemptJob[]) => jobs.filter((job) => job.kind === 'fix' && job.createdAt > test.createdAt)

export const fixAttempts = (first: number, jobs: FixAttemptJob[]): number[] => {
  const attempts = [first]
  for (;;) {
    const test = lastTestOf(attempts.at(-1) ?? first, jobs)
    if (test?.result?.fixed !== false) return attempts
    const next = fixesAfter(test, jobs)
      .filter((job) => job.state === 'done')
      .map((job) => prNumberOfUrl(job.result?.prUrl))
      .find((number): number is number => number !== null && !attempts.includes(number))
    if (next === undefined) return attempts
    attempts.push(next)
  }
}

export const retryOf = (number: number, jobs: FixAttemptJob[]): FixRetry => {
  const test = lastTestOf(number, jobs)
  const latest = test?.result?.fixed === false ? fixesAfter(test, jobs).at(-1) : undefined
  if (!latest) return 'none'
  return latest.state === 'queued' || latest.state === 'running' ? 'running' : 'stopped'
}

const LABEL: Record<FixStepId, string> = { pr: 'Pull request', demo: 'On demo', devtest: 'Dev test on demo', ticket: 'QA / done' }

const withQa = (state: string) => /qa/i.test(state) && !/fail/i.test(state)

const prStep = (pr: FixFacts['pr'], queue: FixQueue | null = null): Omit<FixStep, 'id' | 'label'> => {
  if (!pr) return { status: 'now', note: 'No pull request yet' }
  if (pr.state === 'open' && queue) return queue.stopped ? { status: 'problem', note: `Merge queue stopped: ${queue.note}` } : { status: 'now', note: `#${pr.number} in the merge queue` }
  if (pr.state === 'merged') return { status: 'done', note: `#${pr.number} merged` }
  if (pr.state === 'closed') return { status: 'problem', note: `#${pr.number} closed, not merged` }
  return { status: 'now', note: `#${pr.number} ${pr.draft ? 'draft' : 'open'}, not merged` }
}

const demoStep = (facts: FixFacts): Omit<FixStep, 'id' | 'label'> => {
  const { rollout } = facts
  if (rollout?.state === 'on-demo') return { status: 'done', note: 'On demo' }
  if (rollout?.state === 'waiting') return { status: 'now', note: `Merged, waiting for it to reach demo (checked ${rollout.checks} ${rollout.checks === 1 ? 'time' : 'times'})` }
  if (rollout) return { status: 'problem', note: `Could not tell whether it is on demo: ${rollout.note}` }
  if (!facts.watched) return { status: 'problem', note: `Merged, but the app is not watching it: automatic is off for ${facts.ticket}` }
  return { status: 'now', note: 'Merged; the app starts watching it for demo within a few minutes' }
}

const caseCount = (cases: DevTestCase[]) => {
  const failed = cases.filter((entry) => !entry.passed).length
  return failed > 0 ? `${failed} of ${cases.length} cases failed` : `all ${cases.length} cases passed`
}

const devTestStep = (facts: FixFacts): Omit<FixStep, 'id' | 'label'> & { now?: string } => {
  const latest = facts.devTests.at(-1)
  if (!latest) return facts.watched ? { status: 'now', note: 'On demo; the dev test starts soon' } : { status: 'problem', note: `On demo, but no dev test runs: automatic is off for ${facts.ticket}` }
  if (latest.state === 'queued') return { status: 'now', note: 'Queued' }
  if (latest.state === 'running') return { status: 'now', note: 'Running', now: 'On demo; Claude is dev testing it now' }
  if (latest.state === 'done' && latest.fixed === true) return { status: 'done', note: latest.cases.length > 0 ? caseCount(latest.cases) : 'Passed', now: 'The dev test on demo passed' }
  if (latest.state === 'done' && latest.fixed === false)
    return { status: 'problem', note: latest.cases.length > 0 ? caseCount(latest.cases) : 'Failed', now: `The dev test on demo found the bug still there${latest.cases.length > 0 ? `: ${caseCount(latest.cases)}` : ''}` }
  return { status: 'problem', note: 'Could not tell', now: 'The dev test could not tell whether the fix works' }
}

const RETRY_NEXT: Record<FixRetry, string> = {
  running: 'Claude is writing a new fix for the failed case now. When it opens the pull request, it shows here; after you merge it, the app dev tests it on demo again.',
  stopped: 'The new fix stopped without a pull request. Start a new fix to try again.',
  none: 'Nothing runs by itself now. Start a new fix: Claude gets the failed case and opens a new pull request.',
}

const earlierLine = (earlier: EarlierFix | null, pr: FixFacts['pr']): string => {
  if (!earlier || !pr) return ''
  const failed = earlier.cases.length > 0 ? `: ${caseCount(earlier.cases)}` : ''
  return `Why a new fix: #${earlier.number} did not fix it on demo${failed}`
}

const turnOf = (facts: FixFacts, steps: Record<FixStepId, FixStepStatus>): FixTurn => {
  const latest = facts.devTests.at(-1)
  if (facts.ticketState?.type === 'completed') return 'done'
  if (facts.ticketState && withQa(facts.ticketState.name)) return 'qa'
  if (!facts.pr) return 'app'
  if (facts.pr.state === 'open' && facts.queue && !facts.queue.stopped) return 'app'
  if (facts.pr.state !== 'merged' || !facts.watched || steps.demo === 'problem') return 'you'
  if (steps.demo === 'now' || latest?.state === 'queued' || latest?.state === 'running') return 'app'
  if (latest?.fixed === false) return facts.retry === 'running' ? 'app' : 'you'
  return 'you'
}

const headlineOf = (facts: FixFacts, now: string): string => {
  if (facts.pr?.state === 'open' && facts.queue) return facts.queue.stopped ? `The merge queue stopped #${facts.pr.number}` : `#${facts.pr.number} is in the merge queue: ${facts.queue.note || 'waiting for the checks'}`
  if (facts.pr?.state === 'open') return `Review and merge #${facts.pr.number}`
  const latest = facts.devTests.at(-1)
  if (facts.pr?.state === 'merged' && latest?.state === 'done' && latest.fixed === false && facts.retry === 'running') return 'Claude is writing a new fix'
  return now
}

const nextOf = (facts: FixFacts, steps: Record<FixStepId, FixStepStatus>): string => {
  const latest = facts.devTests.at(-1)
  if (facts.ticketState?.type === 'completed') return ''
  if (facts.ticketState && withQa(facts.ticketState.name)) return 'QA tests it next.'
  if (!facts.pr) return 'Claude writes the fix and opens a draft pull request.'
  if (facts.pr.state === 'open' && facts.queue) return facts.queue.stopped ? `${facts.queue.note}. Open the pull request to fix it or queue it again.` : 'The app merges it when the checks pass, then watches it until it is on demo, and Claude dev tests it there.'
  if (facts.pr.state === 'open') return 'After you merge it, the app watches it until it is on demo, then Claude dev tests it there.'
  if (facts.pr.state === 'closed') return 'The pull request was closed without merging. Start a new fix if it is still needed.'
  if (!facts.watched && steps.devtest !== 'done') return 'Click the button to have the app watch it to demo and dev test it.'
  if (steps.demo === 'problem') return 'Open the project page to see why, or have the app check demo again there.'
  if (steps.demo === 'now') return 'When it is on demo, Claude dev tests it there.'
  if ((latest?.state === 'queued' || latest?.state === 'running') && facts.escalation) return 'The dev test only adds a comment: a CS escalation stays In Progress until you move it to Done.'
  if (latest?.state === 'queued' || latest?.state === 'running') return `When the dev test passes, it moves ${facts.ticket} to ${facts.moveTo ?? 'Ready for QA'}.`
  if (latest?.fixed === false) return RETRY_NEXT[facts.retry]
  if (steps.devtest === 'problem') return 'Read the report, then run the dev test again from the project page.'
  if (facts.escalation) return `Move ${facts.ticket} to Done when all its work is done. A CS escalation never goes to Ready for QA.`
  return `Move ${facts.ticket} to ${facts.moveTo ?? 'Ready for QA'} if the dev test did not.`
}

export const fixProgress = (facts: FixFacts): FixProgress => {
  const state = facts.ticketState
  const closed = state?.type === 'completed'
  const pr = prStep(facts.pr, facts.queue ?? null)
  const demo = pr.status === 'done' ? demoStep(facts) : { status: 'todo' as const, note: '' }
  const devtest = demo.status === 'done' ? devTestStep(facts) : { status: 'todo' as const, note: '' }
  const ticketNote = state ? `${facts.ticket} is ${state.name}` : ''
  const ticket = closed ? { status: 'done' as const, note: ticketNote } : devtest.status === 'done' || (state && withQa(state.name)) ? { status: 'now' as const, note: ticketNote } : { status: 'todo' as const, note: ticketNote }
  const raw = { pr, demo, devtest, ticket }
  const steps = (Object.keys(LABEL) as FixStepId[]).map((id) => ({ id, label: id === 'ticket' && facts.escalation ? 'Done' : LABEL[id], status: closed ? ('done' as const) : raw[id].status, note: raw[id].note }))
  const current = steps.find((step) => step.status !== 'done' && step.status !== 'todo')
  const devTestNow = 'now' in devtest && devtest.now ? devtest.now : devtest.note
  const now = closed ? `Done: ${ticketNote}` : state && withQa(state.name) ? `With QA: ${ticketNote}` : current?.id === 'devtest' || current?.id === 'ticket' ? devTestNow : (current?.note ?? ticketNote)
  const latest = demo.status === 'done' ? facts.devTests.at(-1) : undefined
  const statuses = Object.fromEntries(steps.map((step) => [step.id, step.status])) as Record<FixStepId, FixStepStatus>
  const shown = latest ? { cases: latest.cases, report: latest.detail, of: facts.pr?.number ?? null } : { cases: [], report: '', of: null }
  return {
    turn: turnOf(facts, statuses),
    steps,
    pr: facts.pr && { number: facts.pr.number, url: facts.pr.url },
    earlier: earlierLine(facts.earlier, facts.pr),
    history: facts.earlier,
    now: headlineOf(facts, now),
    next: nextOf(facts, statuses),
    cases: shown.cases,
    casesOf: shown.cases.length > 0 ? shown.of : null,
    report: shown.report,
    canWatch: !facts.watched && facts.pr?.state === 'merged' && !closed,
    canRefix: latest?.state === 'done' && latest.fixed === false && facts.retry !== 'running' && !closed,
    escalation: facts.escalation === true,
    moveTo: facts.moveTo ?? 'Ready for QA',
  }
}

export interface FixPrInput {
  number: number
  url: string
  title: string
  summary: string
  replacedBy: number | null
  facts: FixFacts
}

export interface FixPrRow {
  number: number
  url: string
  title: string
  summary: string
  replacedBy: number | null
  progress: FixProgress
}

const stillCounts = (row: FixPrRow) => row.replacedBy === null && row.progress.steps[0]?.status !== 'problem'

export const fixOverview = (inputs: FixPrInput[]): { main: FixPrRow | null; rows: FixPrRow[] } => {
  const rows = inputs.map(({ facts, ...rest }) => ({ ...rest, progress: fixProgress(facts) })).sort((left, right) => right.number - left.number)
  const counted = rows.filter(stillCounts)
  const main = counted.find((row) => row.progress.turn === 'you') ?? counted.find((row) => row.progress.turn === 'app') ?? counted[0] ?? rows[0] ?? null
  return { main, rows }
}
