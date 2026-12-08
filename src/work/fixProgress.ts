export type FixStepId = 'pr' | 'demo' | 'devtest' | 'ticket'
export type FixStepStatus = 'done' | 'now' | 'problem' | 'todo'

export interface FixFacts {
  ticket: string
  pr: { number: number; state: 'open' | 'closed' | 'merged'; draft: boolean } | null
  rollout: { state: 'waiting' | 'on-demo' | 'blocked' | 'gave-up'; note: string; checks: number } | null
  devTests: { state: 'queued' | 'running' | 'done' | 'failed'; fixed: boolean | null; detail: string }[]
  ticketState: { name: string; type: string } | null
  watched: boolean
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

const devTestStep = (facts: FixFacts): Omit<FixStep, 'id' | 'label'> => {
  const latest = facts.devTests.at(-1)
  if (!latest) return facts.watched ? { status: 'now', note: 'On demo; the dev test starts soon' } : { status: 'problem', note: `On demo, but no dev test runs: automatic is off for ${facts.ticket}` }
  if (latest.state === 'queued') return { status: 'now', note: 'On demo; the dev test is queued' }
  if (latest.state === 'running') return { status: 'now', note: 'On demo; Claude is dev testing it now' }
  if (latest.state === 'done' && latest.fixed === true) return { status: 'done', note: `Dev test passed${latest.detail ? `: ${latest.detail}` : ''}` }
  if (latest.state === 'done' && latest.fixed === false) return { status: 'problem', note: `Dev test on demo failed: ${latest.detail}` }
  return { status: 'problem', note: `The dev test could not tell${latest.detail ? `: ${latest.detail}` : ''}` }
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
  const steps = (Object.keys(LABEL) as FixStepId[]).map((id) => ({ id, label: LABEL[id], ...(closed ? { ...raw[id], status: 'done' as const } : raw[id]) }))
  const now = closed
    ? `Done: ${ticketNote}`
    : state && withQa(state.name)
      ? `With QA: ${ticketNote}`
      : (steps.find((step) => step.status !== 'done' && step.status !== 'todo')?.note ?? ticketNote)
  return { steps, now, canWatch: !facts.watched && facts.pr?.state === 'merged' && !closed }
}
