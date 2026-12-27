import { FLOWS } from '../../help/howToUse.ts'

export const STEPS = [
  { id: 'computer', name: 'This computer' },
  { id: 'connect', name: 'Linear and Slack' },
  { id: 'machines', name: 'More machines' },
  { id: 'autopilot', name: 'How much Claude may do' },
  { id: 'practice', name: 'Practice review' },
] as const
export type StepId = (typeof STEPS)[number]['id']

export const isStep = (value: unknown): value is StepId => STEPS.some((step) => step.id === value)
export const positionOf = (step: StepId): number => STEPS.findIndex((one) => one.id === step)
export const stepAfter = (step: StepId): StepId | null => STEPS[positionOf(step) + 1]?.id ?? null

const SKIPS = ['computer', 'linear', 'claude-linear', 'slack', 'practice'] as const
export type Skip = (typeof SKIPS)[number]

export interface SetupState {
  step: StepId
  // The furthest step you opened: the steps up to it can be opened again.
  reached: StepId
  // What was not ready when you went on.
  skipped: Skip[]
  finishedAt: string | null
  leftAt: string | null
  // "Hide this list" on Work.
  hidden: boolean
}

const NEW: SetupState = { step: 'computer', reached: 'computer', skipped: [], finishedAt: null, leftAt: null, hidden: false }
const further = (one: StepId, other: StepId): StepId => (positionOf(one) >= positionOf(other) ? one : other)

export const readSetup = (stored: unknown): SetupState => {
  const given = (typeof stored === 'object' && stored !== null ? stored : {}) as Partial<Record<keyof SetupState, unknown>>
  const step = isStep(given.step) ? given.step : NEW.step
  const time = (value: unknown) => (typeof value === 'string' ? value : null)
  return {
    step,
    reached: further(isStep(given.reached) ? given.reached : NEW.reached, step),
    skipped: Array.isArray(given.skipped) ? SKIPS.filter((skip) => (given.skipped as unknown[]).includes(skip)) : [],
    finishedAt: time(given.finishedAt),
    leftAt: time(given.leftAt),
    hidden: given.hidden === true,
  }
}

export interface SetupChange {
  step?: StepId
  // True: it was not ready when you went on. False: it is ready now.
  skipped?: Partial<Record<Skip, boolean>>
  finish?: boolean
  leave?: boolean
  hide?: boolean
}

export const changedSetup = (before: SetupState, change: Record<string, unknown>, now: string): SetupState => {
  const skipped = (typeof change.skipped === 'object' && change.skipped !== null ? change.skipped : {}) as Partial<Record<Skip, unknown>>
  const step = isStep(change.step) ? change.step : before.step
  return {
    step,
    reached: further(before.reached, step),
    skipped: SKIPS.filter((skip) => (typeof skipped[skip] === 'boolean' ? skipped[skip] : before.skipped.includes(skip))),
    finishedAt: change.finish === true ? now : before.finishedAt,
    leftAt: change.leave === true ? now : before.leftAt,
    hidden: change.hide === true || before.hidden,
  }
}

// Only a copy made by the installer opens the setup, and only until somebody finished or left it.
export const opensByItself = (installed: boolean, state: SetupState): boolean => installed && state.finishedAt === null && state.leftAt === null

// After the last step "Open the setup again" starts at the first one.
export const startStep = (state: SetupState): StepId => (state.finishedAt === null ? state.step : 'computer')

export interface ToDo {
  id: Skip | 'go-on' | 'learn'
  title: string
  text: string
  button: string
  // A step of the setup, or null for Settings › How to use.
  step: StepId | null
}

const SKIPPED: Record<Skip, Omit<ToDo, 'id'>> = {
  computer: { title: 'This computer', text: 'Something was missing. Claude cannot work without it.', button: 'Check', step: 'computer' },
  linear: { title: 'Linear', text: 'You skipped it. Needed to see your tickets.', button: 'Set up', step: 'connect' },
  'claude-linear': { title: 'Linear for Claude', text: 'It was not ready. Needed so Claude can read a ticket.', button: 'Set up', step: 'connect' },
  slack: { title: 'Slack', text: 'You skipped it. Needed for alerts.', button: 'Set up', step: 'connect' },
  practice: { title: 'Practice review', text: 'You skipped it. It takes two minutes.', button: 'Try it', step: 'practice' },
}

export const toDoAfterSetup = (installed: boolean, state: SetupState, linear: boolean): ToDo[] => {
  if (!installed || state.hidden) return []
  const goOn: ToDo[] = state.finishedAt === null ? [{ id: 'go-on', title: 'The setup', text: `You are at step ${positionOf(state.step) + 1} of ${STEPS.length}: ${STEPS[positionOf(state.step)].name}.`, button: 'Go on', step: state.step }] : []
  const skipped = state.skipped.filter((skip) => skip !== 'linear' || !linear).map((skip): ToDo => ({ id: skip, ...SKIPPED[skip] }))
  return [...goOn, ...skipped, { id: 'learn', title: 'Learn the app', text: `${FLOWS.length} short guides, one for each thing you do here.`, button: 'Open How to use', step: null }]
}
