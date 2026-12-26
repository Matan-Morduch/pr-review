export interface BuildGoal {
  active: boolean
  runs: number
  idle: number
  stopped: string | null
  waiting?: string[]
}

export interface RunOutcome {
  order: readonly string[]
  done: readonly string[]
  blocked: string
  progressed: boolean
  inSessions?: readonly string[]
}

export const MAX_GOAL_RUNS = 12
const MAX_IDLE_RUNS = 2
export const PROGRESS_TOOL_CALLS = 20

export const startGoal = (): BuildGoal => ({ active: true, runs: 1, idle: 0, stopped: null })

const stop = (goal: BuildGoal, stopped: string | null) => ({ goal: { ...goal, active: false, stopped, waiting: undefined }, continueWith: null })

export const nextGoal = (goal: BuildGoal, outcome: RunOutcome): { goal: BuildGoal; continueWith: string[] | null } => {
  if (!goal.active) return { goal, continueWith: null }
  const left = outcome.order.filter((id) => !outcome.done.includes(id))
  if (left.length === 0) return stop(goal, null)
  if (outcome.blocked) return stop(goal, `Claude needs you: ${outcome.blocked}`)
  if (left.every((id) => outcome.inSessions?.includes(id))) return { goal: { ...goal, idle: 0, waiting: left }, continueWith: null }
  const idle = outcome.progressed ? 0 : goal.idle + 1
  if (idle >= MAX_IDLE_RUNS) return stop({ ...goal, idle }, `Stopped: ${MAX_IDLE_RUNS} tries in a row made no progress. Ask Claude what is wrong.`)
  if (goal.runs >= MAX_GOAL_RUNS) return stop(goal, `Stopped after ${MAX_GOAL_RUNS} tries without finishing. Ask Claude what is left.`)
  return { goal: { ...goal, runs: goal.runs + 1, idle, waiting: undefined }, continueWith: left }
}

export const doneIn = (answer: string): string[] =>
  [...new Set([...answer.matchAll(/"done"\s*:\s*\[([^\]]*)\]/g)].flatMap((match) => [...match[1].matchAll(/"([A-Za-z0-9._-]{1,20})"/g)].map((id) => id[1])))]

export const blockedIn = (answer: string): string => {
  const reasons = [...answer.matchAll(/"blocked"\s*:\s*"((?:[^"\\]|\\.)*)"/g)].map((match) => match[1].trim())
  return (reasons.at(-1) ?? '').slice(0, 300)
}
