export type Level = 'self' | 'ask' | 'never'

export type ActionId = 'investigate' | 'check-demo' | 'feature-check' | 'scan' | 'fix' | 'ticket' | 'handover' | 'move' | 'run-command' | 'ticket-fix' | 'rollout-retry' | 'next-slices' | 'restack' | 'prepare' | 'merge'

export interface ActionRow {
  id: ActionId
  name: string
  note: string
  levels: Level[]
  start: Level
  // Started by your click or by a check that already runs: follows its row, but not the project's switch or the daily cap.
  chain?: true
  // Goes on with a build you started, so the project's switch does not stop it; it still counts towards the daily cap.
  ownSwitch?: true
}

const ALL: Level[] = ['self', 'ask', 'never']

export const ACTIONS: ActionRow[] = [
  { id: 'investigate', name: 'Investigate new bugs', note: 'read-only · one 👀 reaction', levels: ALL, start: 'self' },
  { id: 'check-demo', name: 'Watch rollouts, check fixes on demo', note: 'writes to test only · demo data, up to 3 CI runs', levels: ALL, start: 'self' },
  { id: 'feature-check', name: 'Check the whole feature on demo when all its PRs are merged', note: 'once per finished plan · one feature at a time · up to 3 CI runs', levels: ALL, start: 'ask' },
  { id: 'scan', name: 'Read Slack and production on a schedule', note: 'read-only · requests once a day, spec twice a day, production after release', levels: ['self', 'never'], start: 'self' },
  { id: 'fix', name: 'Open a draft fix PR when confident', note: 'a failed check on demo drops it to Ask me', levels: ALL, start: 'ask' },
  { id: 'ticket', name: 'Create Linear tickets for dev-test bugs', note: 'batched: "Create 3 tickets"', levels: ALL, start: 'ask' },
  { id: 'handover', name: 'Hand frontend bugs over (Slack DM)', note: 'by itself it waits 10 minutes and for your work hours', levels: ALL, start: 'ask' },
  { id: 'move', name: 'Move my fixed tickets to Ready for QA / Done', note: 'Undo from the log', levels: ALL, start: 'ask' },
  { id: 'run-command', name: 'Run commands for me', note: 'runs as you · exact command shown first', levels: ['ask', 'never'], start: 'ask' },
  { id: 'ticket-fix', name: 'Ticket + fix: start the fix after the ticket', note: 'only after your click on Ticket + fix', levels: ALL, start: 'self', chain: true },
  { id: 'rollout-retry', name: 'Check again while demo still rolls out', note: 'every 5 minutes, for up to an hour', levels: ['self', 'never'], start: 'self', chain: true },
  { id: 'next-slices', name: 'Start the next slices when a slice opens its draft PR', note: 'before you review or merge it · counts towards the daily cap', levels: ALL, start: 'ask', ownSwitch: true },
  { id: 'restack', name: 'Restack a PR when its parent merges', note: 'rebases it onto the base without the parent\'s commits · pushes with --force-with-lease · a real conflict stops it', levels: ALL, start: 'ask' },
  { id: 'prepare', name: 'Prepare the next review of each stack', note: 'read-only · once per commit, after its checks and pre-review · at most 2 at a time · otherwise press Order the review on the pull request', levels: ['self', 'never'], start: 'self' },
  { id: 'merge', name: 'Merge', note: 'only through the queue, after you approve', levels: ['never'], start: 'never' },
]

const ROW = new Map(ACTIONS.map((row) => [row.id, row]))
export const rowOf = (action: ActionId): ActionRow => ROW.get(action) as ActionRow
export const isAction = (value: unknown): value is ActionId => typeof value === 'string' && ROW.has(value as ActionId)

export type Levels = Record<ActionId, Level>

export interface Policy {
  on: boolean
  levels: Levels
}

const levelsFrom = (pick: (row: ActionRow) => Level): Levels => Object.fromEntries(ACTIONS.map((row) => [row.id, pick(row)])) as Levels

export const newLevels = (): Levels => levelsFrom((row) => row.start)

// With the switch on, the app did all of this by itself before the table existed. With it off every step was your click, which is what Ask me is.
export const levelsOfToday = (auto: boolean): Levels => (auto ? levelsFrom((row) => (row.levels.includes('self') && !row.ownSwitch ? 'self' : row.start)) : newLevels())

export const cleanLevels = (value: unknown, before: Levels): Levels => {
  const given = (typeof value === 'object' && value !== null ? value : {}) as Partial<Record<ActionId, unknown>>
  return levelsFrom((row) => row.levels.find((level) => level === given[row.id]) ?? (row.levels.includes(before[row.id]) ? before[row.id] : row.start))
}

// null is no limit.
export interface Limits {
  runsPerDay: number | null
  budgetPerDay: number | null
}
export const NO_LIMITS: Limits = { runsPerDay: null, budgetPerDay: null }
export const START_LIMITS: Limits = NO_LIMITS
export const MAX_TRIES = 3

export interface DayCount {
  runs: number
  cost: number
}

export type LimitReached = 'cap' | 'budget' | null
export const limitReached = (today: DayCount, limits: Limits): LimitReached =>
  limits.runsPerDay !== null && today.runs >= limits.runsPerDay ? 'cap' : limits.budgetPerDay !== null && today.cost >= limits.budgetPerDay ? 'budget' : null
export const hasLimit = (limits: Limits): boolean => limits.runsPerDay !== null || limits.budgetPerDay !== null
export const limitsWords = (limits: Limits): string =>
  hasLimit(limits) ? `Daily limits · ${limits.runsPerDay ?? 'any'} runs, ${limits.budgetPerDay === null ? 'any cost' : `$${limits.budgetPerDay}`}` : 'No daily limit'

export interface DecideContext {
  policy: Policy
  paused: boolean
  today: DayCount
  limits: Limits
  held?: boolean
  // Checks on demo that showed this bug is still there.
  failedChecks?: number
  // The follow-up of something you clicked, so it needs no second yes.
  clicked?: boolean
}

export type SkipReason = 'never' | 'hold' | 'tries' | 'off' | 'paused' | 'cap' | 'budget'
export type Decision = { do: 'run' } | { do: 'propose'; why: 'level' | 'failed-check' } | { do: 'skip'; why: SkipReason }

const STOPPED_BY_HOLD: ReadonlySet<ActionId> = new Set(['fix', 'handover', 'move', 'ticket-fix'])

const skip = (why: SkipReason): Decision => ({ do: 'skip', why })

export const decide = (action: ActionId, context: DecideContext): Decision => {
  const { policy, paused, today, limits, held = false, failedChecks = 0, clicked = false } = context
  const row = rowOf(action)
  const level = row.levels.includes(policy.levels[action]) ? policy.levels[action] : row.start
  if (action === 'merge') return skip('never')
  if (held && STOPPED_BY_HOLD.has(action)) return skip('hold')
  if (action === 'fix' && failedChecks >= MAX_TRIES) return skip('tries')
  if (!clicked) {
    if (!policy.on && !row.chain && !row.ownSwitch) return skip('off')
    if (level === 'never') return skip('never')
    if (level === 'ask') return { do: 'propose', why: 'level' }
    if (action === 'fix' && failedChecks > 0) return { do: 'propose', why: 'failed-check' }
  }
  if (paused) return skip('paused')
  if (row.chain || clicked) return { do: 'run' }
  const limit = limitReached(today, limits)
  return limit ? skip(limit) : { do: 'run' }
}

export const REASON_TEXT: Record<SkipReason, string> = {
  never: 'this action is set to Never',
  hold: 'another part of this bug is still open',
  tries: `stopped after ${MAX_TRIES} tries that did not fix it on demo`,
  off: 'Autopilot is off for this project',
  paused: 'Autopilot is paused',
  cap: 'the runs for today are used up',
  budget: 'the budget for today is used up',
}

export const headerText = ({ on, levels }: Policy): string => {
  if (!on) return 'off'
  const count = (level: Level) => ACTIONS.filter((row) => !row.chain && levels[row.id] === level).length
  return `${count('self')} by itself, ${count('ask')} ask`
}

// A page header has little room: there the line says only Autopilot (and paused), the counts are in the tooltip and the table it opens.
export const chipLabel = (policy: Policy, { paused, short }: { paused: boolean; short: boolean }): { text: string; tip: string } => {
  const counts = headerText(policy)
  const detail = paused ? `paused (${counts})` : counts
  return { text: short ? (paused ? 'Autopilot · paused' : 'Autopilot') : `Autopilot · ${paused ? 'paused' : counts}`, tip: `Autopilot: ${detail}` }
}
