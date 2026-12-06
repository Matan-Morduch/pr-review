export type StepState = 'done' | 'now' | 'next' | 'failed'

export interface StepView {
  key: string
  label: string
  state: StepState
  note: string
}

const BUILD = [
  ['ticket', 'Ticket in Linear'],
  ['worktree', 'Branch and worktree'],
  ['test', 'Failing test first'],
  ['code', 'Code'],
  ['green', 'Tests green'],
  ['pr', 'Draft pull request'],
] as const

const TEMPLATES: Record<string, readonly (readonly [string, string])[]> = {
  build: BUILD,
  fix: BUILD.slice(1),
  research: [
    ['read', 'Read the Slack thread'],
    ['code', 'Read the spec and the code'],
    ['write', 'Write the research'],
  ],
}

const STEP_LINE = /^\[step:([a-z]+)\][ \t]*(.*)$/gm

export const reachedSteps = (texts: readonly string[]): Record<string, string> => {
  const reached: Record<string, string> = {}
  for (const text of texts) for (const [, key, note] of text.matchAll(STEP_LINE)) reached[key] = note.trim().slice(0, 160)
  return reached
}

export const stepsView = (kind: string, reached: Record<string, string>, state: 'queued' | 'running' | 'done' | 'failed'): StepView[] | null => {
  const template = TEMPLATES[kind]
  if (!template) return null
  const firstOpen = template.findIndex(([key]) => !(key in reached))
  return template.map(([key, label], index) => {
    const done = state === 'done' || key in reached
    const current = index === firstOpen && (state === 'running' || state === 'failed')
    return { key, label, note: reached[key] ?? '', state: done ? 'done' : current ? (state === 'failed' ? 'failed' : 'now') : 'next' }
  })
}

export const stepRule = (kind: string): string => {
  const template = TEMPLATES[kind]
  if (!template) return ''
  return `So that Matan can follow your progress in the app, each time you finish a stage write one line on its own, exactly "[step:KEY] a few words", for example "[step:${template[0][0]}] done". The keys, in this order: ${template.map(([key]) => key).join(', ')}.`
}
