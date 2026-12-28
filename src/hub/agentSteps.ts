import { ownerName } from '../lib/owner'

export type StepState = 'done' | 'now' | 'next' | 'failed' | 'skipped'

export interface StepView {
  key: string
  label: string
  state: StepState
  note: string
  href?: string
}

const WORK_ON_PR = [
  ['work', 'Working on the PR'],
  ['polish', 'Cleaning up the code'],
  ['pr', 'Draft pull request'],
] as const

const TEMPLATES: Record<string, readonly (readonly [string, string])[]> = {
  build: [['ticket', 'Ticket in Linear'], ...WORK_ON_PR],
  fix: WORK_ON_PR,
  implement: WORK_ON_PR,
  verify: [
    ['demo', 'Fix on demo'],
    ['plan', 'Test plan'],
    ['local', 'Passes on this machine'],
    ['ci', 'CI runs'],
    ['ticket', 'Ticket updated'],
  ],
  devtest: [
    ['plan', 'Plan'],
    ['playwright', 'Tests on demo'],
    ['report', 'Report'],
  ],
  'e2e-run': [
    ['plan', 'Plan'],
    ['specs', 'Tests written'],
    ['pr', 'Draft pull request'],
    ['ci', 'Ran in CI on demo'],
    ['triage', 'Sort what failed'],
  ],
  'e2e-ship': [
    ['commit', 'Commits'],
    ['ci', 'CI runs them'],
    ['pr', 'Draft pull request'],
  ],
  research: [
    ['read', 'Read the Slack thread'],
    ['code', 'Read the spec and the code'],
    ['write', 'Write the research'],
  ],
}

const OPTIONAL = new Set(['polish'])
const OLD_WORK_KEYS = ['worktree', 'test', 'code', 'green']

const STEP_LINE = /^\[step:([a-z0-9-]+)\][ \t]*(.*)$/gm

export const reachedSteps = (texts: readonly string[]): Record<string, string> => {
  const reached: Record<string, string> = {}
  for (const text of texts) for (const [, key, note] of text.matchAll(STEP_LINE)) reached[key] = note.trim().slice(0, 160)
  return reached
}

const withOldKeys = (kind: string, reached: Record<string, string>): Record<string, string> => {
  if (kind === 'devtest') return 'ci' in reached && !('plan' in reached) ? { plan: '', ...reached } : reached
  if (kind === 'research' || 'work' in reached) return reached
  const old = OLD_WORK_KEYS.filter((key) => key in reached)
  return old.length > 0 && old.includes('green') ? { ...reached, work: reached.green } : reached
}

export const stepsView = (kind: string, given: Record<string, string>, state: 'queued' | 'running' | 'done' | 'failed', rework = false): StepView[] | null => {
  const template = TEMPLATES[kind]
  if (!template) return null
  const reached = withOldKeys(kind, given)
  const workIndex = template.findIndex(([key]) => key === 'work')
  const isDone = (key: string, index: number) => (rework ? index < workIndex || (key !== 'work' && key !== 'pr' && key in reached) : key in reached)
  const firstOpen = rework ? workIndex : template.findIndex(([key], index) => !isDone(key, index))
  const reachedLater = (index: number) => template.slice(index + 1).some(([key]) => key in reached) || state === 'done'
  return template.map(([key, label], index) => {
    const note = reached[key] ?? ''
    const current = index === firstOpen && (state === 'running' || state === 'failed')
    if (current) return { key, label, note, state: state === 'failed' ? 'failed' : 'now' }
    if (isDone(key, index)) return { key, label, note, state: 'done' }
    if (OPTIONAL.has(key) && (rework || reachedLater(index))) return { key, label, note, state: 'skipped' }
    if (state === 'done' && !rework) return { key, label, note, state: 'done' }
    return { key, label, note, state: 'next' }
  })
}

export const stepRule = (kind: string): string => {
  const template = TEMPLATES[kind]
  if (!template) return ''
  const keys = template.map(([key]) => key)
  const polish = keys.includes('polish')
    ? ' Run the polishing-a-branch skill only once, just before you open the draft pull request for the first time, and write "[step:polish]" when it is done. Never run it again on later changes to the same pull request: it runs once more before merging, not on rework.'
    : ''
  return `So that ${ownerName()} can follow your progress in the app, each time you finish a stage write one line on its own, exactly "[step:KEY] a few words". For the ticket stage put the ticket id in the words, for the pull request stage its number. The keys, in this order: ${keys.join(', ')}.${polish}`
}

export const withStepLinks = (steps: StepView[], linearIssueBase: string | null, repo: string): StepView[] =>
  steps.map((step) => {
    const ticket = step.key === 'ticket' ? /[A-Z][A-Z0-9]+-\d+/.exec(step.note)?.[0] : undefined
    if (ticket && linearIssueBase) return { ...step, href: `${linearIssueBase}${ticket}` }
    const pr = step.key === 'pr' ? /#(\d+)/.exec(step.note)?.[1] : undefined
    if (pr) return { ...step, href: `?pr=${encodeURIComponent(`${repo}#${pr}`)}` }
    return step
  })

export const reachedFromResult = (result: Record<string, unknown> | null): Record<string, string> => {
  const reached: Record<string, string> = {}
  if (typeof result?.ticket === 'string' && /^[A-Z][A-Z0-9]+-\d+$/.test(result.ticket)) reached.ticket = result.ticket
  const pr = typeof result?.prUrl === 'string' ? /\/pull\/(\d+)/.exec(result.prUrl)?.[1] : undefined
  if (pr) reached.pr = `#${pr}`
  return reached
}
