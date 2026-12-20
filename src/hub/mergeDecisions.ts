// What a stopped merge asks of you: a real question about a logic conflict, or a commit hook that broke on files the PR does not touch.

export interface Conflict {
  file: string
  base: string
  pr: string
}

export interface Option {
  id: string
  label: string
  detail: string
}

export interface QuestionDecision {
  kind: 'question'
  summary: string
  conflicts: Conflict[]
  options: Option[]
  recommended: string | null
  why: string
  baseRef: string
}

export type HookOffer = { commit: true } | { commit: false; why: string }

export interface HookDecision {
  kind: 'hook'
  summary: string
  hook: string
  failure: string
  paths: string[]
  tried: string
  tree: string
  head: string
  base: string
  baseRef: string
  offer: HookOffer | null
}

export type MergeDecision = QuestionDecision | HookDecision

const text = (value: unknown, max = 600): string => (typeof value === 'string' ? value.trim().slice(0, max) : '')
const record = (value: unknown): Record<string, unknown> | null => (typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : null)

export const lastJson = (answer: string, key: string): Record<string, unknown> | null => {
  const lines = answer.split('\n')
  for (let at = lines.length - 1; at >= 0; at--) {
    const line = lines[at].trim()
    if (!line.startsWith('{') || !line.includes(`"${key}"`)) continue
    try {
      const parsed = record(JSON.parse(line))
      if (parsed && key in parsed) return parsed
    } catch {
      continue
    }
  }
  return null
}

const conflictsOf = (value: unknown): Conflict[] =>
  (Array.isArray(value) ? value : [])
    .map(record)
    .filter((item): item is Record<string, unknown> => item !== null)
    .map((item) => ({ file: text(item.file, 300), base: text(item.base), pr: text(item.pr) }))
    .filter((item) => item.file !== '')
    .slice(0, 8)

const optionsOf = (value: unknown): Option[] =>
  (Array.isArray(value) ? value : [])
    .map(record)
    .filter((item): item is Record<string, unknown> => item !== null)
    .map((item) => ({ id: text(item.id, 4), label: text(item.label, 200), detail: text(item.detail) }))
    .filter((item) => item.id !== '' && item.label !== '')
    .slice(0, 5)

const questionOf = (value: unknown, baseRef: string): QuestionDecision | null => {
  const asked = record(value)
  if (!asked) return null
  const options = optionsOf(asked.options)
  const summary = text(asked.summary)
  if (options.length < 2 || !summary) return null
  const recommended = text(asked.recommended, 4)
  return { kind: 'question', summary, conflicts: conflictsOf(asked.conflicts), options, recommended: options.some((option) => option.id === recommended) ? recommended : null, why: text(asked.why), baseRef }
}

const pathsOf = (value: unknown): string[] => (Array.isArray(value) ? value : []).map((path) => text(path, 300)).filter(Boolean).slice(0, 50)

export const decisionOf = (answer: string, baseRef: string): MergeDecision | null => {
  const parsed = lastJson(answer, 'result')
  if (!parsed) return null
  if (parsed.result === 'stopped') return questionOf(parsed.question, baseRef)
  if (parsed.result !== 'hook-blocked') return null
  return {
    kind: 'hook',
    summary: text(parsed.summary),
    hook: text(parsed.hook, 200) || 'a commit hook',
    failure: text(parsed.failure, 2000),
    paths: pathsOf(parsed.paths),
    tried: text(parsed.tried),
    tree: text(parsed.tree, 64),
    head: text(parsed.head, 64),
    base: text(parsed.base, 64),
    baseRef,
    offer: null,
  }
}

const OBJECT_ID = /^[0-9a-f]{40}$/
const SAFE_PATH = /^(?!-)(?!.*(?:^|\/)\.\.(?:\/|$))[^\0\n]+$/
const EXTERNAL_API_HINT = /\[external-api\]/

// Checked before the button is offered and again on the click. The machine then checks the merge itself.
export const hookCommitRefusal = (decision: HookDecision): string | null => {
  if (EXTERNAL_API_HINT.test(decision.failure)) return 'This is one of the repository’s external-api hook messages, which have a documented fix (rebase on the latest base, or put ~/go/bin on PATH). Claude should apply that fix instead.'
  if (![decision.tree, decision.head, decision.base].every((id) => OBJECT_ID.test(id))) return 'Claude did not report the merge it prepared exactly, so the app cannot make that same commit.'
  if (decision.paths.length === 0) return 'Claude did not name the files the hook fails on, so the app cannot check that this PR does not touch them.'
  if (!decision.paths.every((path) => SAFE_PATH.test(path))) return 'The file names Claude reported are not plain file names in the checkout.'
  return null
}

export const hookCommitMessage = (decision: HookDecision, branch: string): string =>
  [
    `Merge remote-tracking branch 'origin/${decision.baseRef}' into ${branch}`,
    '',
    `Committed by the PR review app on the reviewer's decision, without running the repository’s commit hooks: ${decision.hook} failed on files this merge brings in unchanged from ${decision.baseRef}:`,
    ...decision.paths.slice(0, 10).map((path) => `- ${path}`),
    ...(decision.paths.length > 10 ? [`- and ${decision.paths.length - 10} more`] : []),
  ].join('\n')

const withNote = (note: string) => (note.trim() ? [`The reviewer adds: ${note.trim()}`] : [])

export const answerHint = (decision: QuestionDecision, optionId: string | null, note: string): string => {
  const chosen = decision.options.find((option) => option.id === optionId)
  return [
    `Last time you stopped with this question: ${decision.summary}`,
    ...(chosen ? [`The reviewer chose ${chosen.id}: ${chosen.label}.${chosen.detail ? ` ${chosen.detail}` : ''}`, ...withNote(note)] : [`The reviewer answers: ${note.trim()}`]),
    'Merge the base branch in again and resolve it that way.',
  ].join('\n')
}

export const toolingHint = (decision: HookDecision, note: string): string =>
  [
    `Last time the merge itself was fine, but the commit hook (${decision.hook}) failed on ${decision.paths.slice(0, 5).join(', ') || 'files of the base branch'}:`,
    decision.failure.slice(0, 800),
    'Find out why it fails and fix the cause the normal way: the repository’s install, the node version it asks for, the hook’s own fix step, a regenerated file. Never skip a hook, never use `--no-verify`, never change the hook or its configuration. A fix that belongs in the repository’s tooling, not in this PR, is not yours to make here: if that is all that would help, stop and answer `hook-blocked` again, saying so.',
    ...withNote(note),
  ].join('\n')

export const noteOf = (decision: MergeDecision): string =>
  decision.kind === 'question' ? `Claude needs your choice: ${decision.summary}` : `The code merge is fine; the commit hook (${decision.hook}) fails on files from ${decision.baseRef}`

export const QUESTION_FORMAT = [
  'When you stop because two sides’ logic conflicts, ask the reviewer one real question in the JSON, with the choices you see:',
  '"question": {"summary": "the decision in one sentence", "conflicts": [{"file": "path", "base": "what the base branch does here, in plain words", "pr": "what this PR does here"}], "options": [{"id": "A", "label": "short choice", "detail": "what it means for the code and its tests"}, {"id": "B", ...}], "recommended": "A", "why": "why you recommend it"}',
  'Give two to four options; the reviewer clicks one.',
]

export const HOOK_STEPS = [
  'When a commit hook fails (pre-commit, commit-msg, lint-staged and the like), it is a tooling problem, not a conflict. Read its output and fix the real cause the normal way, then commit again: the hook’s own documented fix (the `[external-api]` messages say theirs), `yarn install` when installed packages differ from the lock file, the node or Go version the repository asks for, a file the hook says to regenerate. Never skip or weaken a hook: never `--no-verify`, no `HUSKY=0`, no `core.hooksPath`, no edit to the hook or its configuration.',
  'If it still fails, and only on files this PR does not change: run `git add` for every resolved file, record `git write-tree`, `git rev-parse HEAD` and `git rev-parse MERGE_HEAD`, then `git merge --abort` and answer `hook-blocked`. The reviewer decides what happens next.',
]

export const HOOK_FIELDS = '"hook": "which hook and step", "failure": "the last lines of its output", "paths": ["files it fails on"], "tried": "what you tried", "tree": "<git write-tree>", "head": "<HEAD>", "base": "<MERGE_HEAD>"'
