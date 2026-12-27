export type Level = 'self' | 'ask' | 'never'

export type ActionId = 'investigate' | 'check-demo' | 'feature-check' | 'scan' | 'fix' | 'ticket' | 'handover' | 'move' | 'run-command' | 'ticket-fix' | 'rollout-retry' | 'next-slices' | 'restack' | 'prepare' | 'preview-test' | 'merge'

export interface ActionRow {
  id: ActionId
  name: string
  note: string
  levels: Level[]
  start: Level
  // Started by your click or by a check that already runs: follows its row, but not the project's switch.
  chain?: true
  // Goes on with a build you started, so the project's switch does not stop it.
  ownSwitch?: true
}

const ALL: Level[] = ['self', 'ask', 'never']

export const ACTIONS: ActionRow[] = [
  { id: 'investigate', name: 'Look into new bugs', note: 'changes nothing · puts one 👀 on the Slack message', levels: ALL, start: 'self' },
  { id: 'check-demo', name: 'Check my fixes on demo', note: 'writes test data on demo only · up to 3 CI runs', levels: ALL, start: 'self' },
  { id: 'feature-check', name: 'Test the finished feature on demo', note: 'when all its PRs are merged · one feature at a time · up to 3 CI runs', levels: ALL, start: 'ask' },
  { id: 'scan', name: 'Look for new requests and problems', note: 'only reads · Slack requests once a day, the spec twice a day, production after a release', levels: ['self', 'never'], start: 'self' },
  { id: 'fix', name: 'Fix bugs it is sure about', note: 'opens a draft PR · a failed check on demo sets it back to Ask me', levels: ALL, start: 'ask' },
  { id: 'ticket', name: 'Create tickets for bugs it finds', note: 'in Linear · asks about several at once', levels: ALL, start: 'ask' },
  { id: 'handover', name: 'Hand bugs to a teammate', note: 'frontend bugs, with a Slack message · by itself it waits 10 minutes, and until messages may go out', levels: ALL, start: 'ask' },
  { id: 'move', name: 'Move my tickets when fixed', note: 'you can undo it in Activity, under History', levels: ALL, start: 'ask' },
  { id: 'run-command', name: 'Run a command I approve', note: 'with your rights · you see the exact command first', levels: ['ask', 'never'], start: 'ask' },
  { id: 'ticket-fix', name: 'Start the fix after its ticket is created', note: 'only after you press Create the ticket and fix it', levels: ALL, start: 'self', chain: true },
  { id: 'rollout-retry', name: 'Check again while the change is not on demo yet', note: 'every 5 minutes, for up to an hour', levels: ['self', 'never'], start: 'self', chain: true },
  { id: 'next-slices', name: 'Start the next part of the plan', note: 'when a part opens its draft PR, before you review it', levels: ALL, start: 'ask', ownSwitch: true },
  { id: 'restack', name: 'Update PRs after a merge', note: 'when the PR below it was merged · pushes the updated branch · stops when two changes do not fit together', levels: ALL, start: 'ask' },
  { id: 'prepare', name: 'Prepare the next review of each stack', note: 'changes nothing · once per version of a PR, after its checks passed and Claude checked it first', levels: ['self', 'never'], start: 'self' },
  { id: 'preview-test', name: 'Test frontend PRs on their preview', note: 'before you review, after Claude checked it first · one at a time · then two short videos when all passed · writes test data on demo only', levels: ALL, start: 'self' },
  { id: 'merge', name: 'Merge', note: 'only one at a time, after you approve', levels: ['never'], start: 'never' },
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

// A table saved before a row existed: the new row does what you chose for the one that does the same kind of work.
const LIKE: Partial<Record<ActionId, ActionId>> = { 'preview-test': 'check-demo' }
export const storedLevels = (value: unknown): Levels => {
  const given = (typeof value === 'object' && value !== null ? value : {}) as Partial<Record<ActionId, unknown>>
  const added = Object.entries(LIKE).flatMap(([row, like]) => (given[row as ActionId] === undefined && given[like] !== undefined ? [[row, given[like]]] : []))
  return cleanLevels({ ...given, ...Object.fromEntries(added) }, newLevels())
}

export const MAX_TRIES = 3

export interface DecideContext {
  policy: Policy
  paused: boolean
  held?: boolean
  // Checks on demo that showed this bug is still there.
  failedChecks?: number
  // The follow-up of something you clicked, so it needs no second yes.
  clicked?: boolean
}

export type SkipReason = 'never' | 'hold' | 'tries' | 'off' | 'paused'
export type Decision = { do: 'run' } | { do: 'propose'; why: 'level' | 'failed-check' } | { do: 'skip'; why: SkipReason }

const STOPPED_BY_HOLD: ReadonlySet<ActionId> = new Set(['fix', 'handover', 'move', 'ticket-fix'])

const skip = (why: SkipReason): Decision => ({ do: 'skip', why })

export const decide = (action: ActionId, context: DecideContext): Decision => {
  const { policy, paused, held = false, failedChecks = 0, clicked = false } = context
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
  return paused ? skip('paused') : { do: 'run' }
}
