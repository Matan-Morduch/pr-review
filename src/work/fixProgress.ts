export type FixStepId = 'pr' | 'demo' | 'devtest' | 'ticket'
export type FixStepStatus = 'done' | 'now' | 'problem' | 'todo'

export interface FixFacts {
  ticket: string
  pr: { number: number; state: 'open' | 'closed' | 'merged'; draft: boolean } | null
  rollout: { state: 'waiting' | 'on-demo' | 'blocked' | 'gave-up'; note: string; checks: number } | null
  devTests: { state: 'queued' | 'running' | 'done' | 'failed'; fixed: boolean | null; detail: string; cases: DevTestCase[] }[]
  ticketState: { name: string; type: string } | null
  watched: boolean
  fixing: boolean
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

export interface FixProgress {
  steps: FixStep[]
  now: string
  next: string
  cases: DevTestCase[]
  report: string
  canWatch: boolean
}

const LABEL: Record<FixStepId, string> = { pr: 'Pull request', demo: 'On demo', devtest: 'Dev test on demo', ticket: 'QA / done' }

const withQa = (state: string) => /qa/i.test(state) && !/fail/i.test(state)

const prStep = (pr: FixFacts['pr']): Omit<FixStep, 'id' | 'label'> => {
  if (!pr) return { status: 'now', note: 'No pull request yet' }
  if (pr.state === 'merged') return { status: 'done', note: `#${pr.number} merged` }
  if (pr.state === 'closed') return { status: 'problem', note: `#${pr.number} was closed without merging` }
  return { status: 'now', note: `${pr.draft ? 'Draft pull request' : 'Pull request'} #${pr.number}, not merged yet` }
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

const nextOf = (facts: FixFacts, steps: Record<FixStepId, FixStepStatus>): string => {
  const latest = facts.devTests.at(-1)
  if (facts.ticketState?.type === 'completed') return ''
  if (facts.ticketState && withQa(facts.ticketState.name)) return 'QA tests it next.'
  if (!facts.pr) return 'Claude writes the fix and opens a draft pull request.'
  if (facts.pr.state === 'open') return 'Review and merge the pull request. After the merge, the app watches it until it is on demo.'
  if (facts.pr.state === 'closed') return 'The pull request was closed without merging. Start a new fix if it is still needed.'
  if (!facts.watched && steps.devtest !== 'done') return 'Click the button to have the app watch it to demo and dev test it.'
  if (steps.demo === 'problem') return 'Open the project page to see why, or have the app check demo again there.'
  if (steps.demo === 'now') return 'When it is on demo, Claude dev tests it there.'
  if (latest?.state === 'queued' || latest?.state === 'running') return `When the dev test passes, it moves ${facts.ticket} to Ready for QA.`
  if (latest?.fixed === false) return facts.fixing ? 'Claude is writing a new fix for the failed case now. When it is merged, the app dev tests it on demo again.' : 'Nothing runs by itself now. Open the failed case, then start a new fix.'
  if (steps.devtest === 'problem') return 'Read the report, then run the dev test again from the project page.'
  return `Move ${facts.ticket} to Ready for QA if the dev test did not.`
}

export const fixProgress = (facts: FixFacts): FixProgress => {
  const state = facts.ticketState
  const closed = state?.type === 'completed'
  const pr = prStep(facts.pr)
  const demo = pr.status === 'done' ? demoStep(facts) : { status: 'todo' as const, note: '' }
  const devtest = demo.status === 'done' ? devTestStep(facts) : { status: 'todo' as const, note: '' }
  const ticketNote = state ? `${facts.ticket} is ${state.name}` : ''
  const ticket = closed ? { status: 'done' as const, note: ticketNote } : devtest.status === 'done' || (state && withQa(state.name)) ? { status: 'now' as const, note: ticketNote } : { status: 'todo' as const, note: ticketNote }
  const raw = { pr, demo, devtest, ticket }
  const steps = (Object.keys(LABEL) as FixStepId[]).map((id) => ({ id, label: LABEL[id], status: closed ? ('done' as const) : raw[id].status, note: raw[id].note }))
  const current = steps.find((step) => step.status !== 'done' && step.status !== 'todo')
  const devTestNow = 'now' in devtest && devtest.now ? devtest.now : devtest.note
  const now = closed ? `Done: ${ticketNote}` : state && withQa(state.name) ? `With QA: ${ticketNote}` : current?.id === 'devtest' || current?.id === 'ticket' ? devTestNow : (current?.note ?? ticketNote)
  const latest = demo.status === 'done' ? facts.devTests.at(-1) : undefined
  const statuses = Object.fromEntries(steps.map((step) => [step.id, step.status])) as Record<FixStepId, FixStepStatus>
  return { steps, now, next: nextOf(facts, statuses), cases: latest?.cases ?? [], report: latest?.detail ?? '', canWatch: !facts.watched && facts.pr?.state === 'merged' && !closed }
}
