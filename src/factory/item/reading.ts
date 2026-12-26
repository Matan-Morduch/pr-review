import type { WorkView } from '../../api'
import type { StepName } from '../../work/work'

export type PageId = 'ticket' | 'understood' | 'design' | 'spec' | 'plan' | 'tasks' | 'split' | 'check'
export interface ReadingPage {
  id: PageId
  label: string
}

const count = (number: number, word: string) => `${number} ${word}${number === 1 ? '' : 's'}`

export const readingOf = (ticket: string | null, work: WorkView | null): ReadingPage[] => [
  ...(ticket ? [{ id: 'ticket' as const, label: 'Ticket' }] : []),
  ...(work?.understand ? [{ id: 'understood' as const, label: 'What Claude understood' }] : []),
  ...(work && work.design.length > 0 ? [{ id: 'design' as const, label: `Design · ${work.design.length}` }] : []),
  ...(work?.specDir ? [{ id: 'spec' as const, label: 'spec.md' }, { id: 'plan' as const, label: 'plan.md' }, { id: 'tasks' as const, label: 'tasks.md' }, { id: 'split' as const, label: 'work-split.md' }] : []),
  ...(work?.check ? [{ id: 'check' as const, label: work.check.status === 'differs' ? `Spec and design · ${count(work.check.differences.length, 'difference')}` : 'Spec and design' }] : []),
]

export const hasDocs = (ticket: string | null, work: WorkView | null): boolean => ticket !== null || work !== null

export interface PlanStep {
  step: StepName
  title: string
  detail: string
  extra?: Record<string, unknown>
}

// Each one runs in the same session and keeps the answers that still fit.
export const planStepsOf = (work: WorkView): PlanStep[] => {
  if (work.kind !== 'ticket' || work.launch) return []
  const onTeam = work.links.some((link) => link.kind === 'canvas') && work.teamMachineName
  return [
    ...(work.understand ? [onTeam ? { step: 'design' as const, title: 'Read it again', detail: `the design on ${work.teamMachineName}, then the ticket`, extra: { thenUnderstand: true } } : { step: 'understand' as const, title: 'Read it again', detail: 'the ticket and its links' }] : []),
    ...(work.specDir ? [{ step: 'clarify' as const, title: 'Find the questions again', detail: 'removes answered ones and adds new ones, your answers stay' }] : []),
    ...(work.audits.length > 0 ? [{ step: 'plan' as const, title: 'Write the plan again', detail: 'and check it again' }, { step: 'split' as const, title: 'Write the tasks again', detail: 'and split them into parts' }] : []),
  ]
}
