import type { ToolNote } from '../review/types'

export interface HubToolNote extends ToolNote {
  pr: string
}

export interface ImproveMessage {
  role: 'me' | 'claude'
  text: string
  at: string
  failed?: boolean
}

export interface ImproveView {
  notes: HubToolNote[]
  handled: Record<string, string>
  messages: ImproveMessage[]
  lastReviewAt: string | null
  running: boolean
}

export const IMPROVE_LINK = '?improve=1'

export const newNotes = (notes: readonly HubToolNote[], lastReviewAt: string | null): HubToolNote[] =>
  lastReviewAt === null ? [...notes] : notes.filter((note) => note.createdAt > lastReviewAt)

export const noteKey = (note: Pick<HubToolNote, 'pr' | 'id'>): string => `${note.pr}:${note.id}`

export const splitNotes = (notes: readonly HubToolNote[], handled: Readonly<Record<string, string>>): { open: HubToolNote[]; history: HubToolNote[] } => ({
  open: notes.filter((note) => handled[noteKey(note)] === undefined),
  history: notes.filter((note) => handled[noteKey(note)] !== undefined),
})

export const reviewedNotes = (notes: readonly HubToolNote[], lastReviewAt: string | null): HubToolNote[] =>
  lastReviewAt === null ? [] : notes.filter((note) => note.createdAt <= lastReviewAt)

export const notesByPr = (notes: readonly HubToolNote[]): [string, HubToolNote[]][] => {
  const groups = new Map<string, HubToolNote[]>()
  for (const note of [...notes].sort((a, b) => b.createdAt.localeCompare(a.createdAt))) groups.set(note.pr, [...(groups.get(note.pr) ?? []), note])
  return [...groups]
}

export const notesSummary = (all: readonly HubToolNote[], lastReviewAt: string | null, handled: Readonly<Record<string, string>> = {}): string => {
  if (all.length === 0) return 'No notes yet'
  const { open: notes, history } = splitNotes(all, handled)
  if (notes.length === 0) return `No new notes · ${history.length} in history`
  if (history.length > 0) return `${notesSummary(notes, lastReviewAt)} · ${history.length} in history`
  const prs = new Set(notes.map((note) => note.pr)).size
  const fresh = newNotes(notes, lastReviewAt).length
  const base = `${notes.length} note${notes.length === 1 ? '' : 's'} from ${prs} PR${prs === 1 ? '' : 's'}`
  return lastReviewAt === null ? `${base} · never reviewed` : fresh === 0 ? `${base} · all reviewed` : `${base} · ${fresh} new since the last review`
}

interface PromptInput {
  reports: string[]
  noteCount: number
  readme: string
  skills: { name: string; text: string }[]
  again: boolean
}

const HAND_OVER_CHARS = 30_000

export const handOver = (earlier: readonly ImproveMessage[], text: string): string =>
  [
    'You are helping me improve my personal PR review tool. You are on my Mac, inside the repo of this tool (the current directory); its rules for agents are in `CLAUDE.md`, follow them.',
    'This conversation started in another session that could not reach the repo. Its messages are below, oldest first; treat them as what was said so far.',
    'Change files only when I tell you to implement something. Then: before editing `vite.config.ts`, anything under `server/`, or a `src/` file the server imports, run `python3 scripts/pending-runs.py` (ignore the line for this conversation itself; if another run is listed, write to a side file and say so). Run `npx tsc --noEmit -p .` and `npx vitest run`. Never commit, push, kill processes, restart the dev server or touch `data/`.',
    '',
    '=== EARLIER MESSAGES ===',
    '',
    earlier
      .map((message) => `--- ${message.role === 'me' ? 'ME' : 'CLAUDE'} (${message.at}) ---\n${message.text.trim()}`)
      .join('\n\n')
      .slice(-HAND_OVER_CHARS),
    '',
    '=== MY MESSAGE NOW ===',
    '',
    text,
  ].join('\n')

export const improvePrompt = ({ reports, noteCount, readme, skills, again }: PromptInput): string =>
  [
    again
      ? 'Run the feedback review again. Below is the current state of everything; it replaces what I sent before.'
      : 'You are helping me improve my personal PR review tool. I review my own pull requests in it, step by step, with a Claude session that orders the change into steps, answers my questions and fixes my comments.',
    '',
    `While reviewing I left ${noteCount} note${noteCount === 1 ? '' : 's'} about the TOOL itself (not about the code under review). Read them together with how each review session went, and tell me how to make the tool better.`,
    '',
    'Where you are: on my Mac, inside the repo of this tool (the current directory). Its rules for agents are in `CLAUDE.md`; follow them.',
    '',
    'Rules for this conversation:',
    '- A feedback review is ideas only: do not edit, create or delete any file for it. You may read the repo to check how something works today.',
    '- Change files only after I tell you to implement something. Then do it here in this repo, rule files and app code alike, run `npx tsc --noEmit -p .` and `npx vitest run`, and tell me what you changed, what you verified and what you did not.',
    '- The app I review in is the dev server of this same repo, and it is running. Before editing `vite.config.ts`, anything under `server/`, or a `src/` file the server imports, run `python3 scripts/pending-runs.py`; ignore the line for this conversation itself, and if any other run is listed, write the change to a side file and say so instead of editing.',
    '- Never commit, push, kill processes, restart the dev server or touch anything under `data/`.',
    '- The tool has two kinds of things to change: its RULES (the skill files quoted below, which drive how Claude orders steps and answers comments) and the APP (screens, buttons, behaviour).',
    '',
    'Answer in this shape:',
    '1. **Top changes** — at most 7, most valuable first. For each: one line saying what to change, whether it is a RULE or an APP change, which notes or session facts it comes from (cite as `owner/repo#123 note #4`), and why it helps.',
    '2. **Rule edits** — for every RULE change, the exact text to add, replace or remove, and in which file and section.',
    '3. **App changes** — for every APP change, a short spec: what I see, what happens when I use it.',
    '4. **Notes you did not act on** — each with the reason, or the question you need answered first.',
    'Also point out patterns the notes do not mention but the sessions show: steps that drew many questions, comments that needed follow-ups, orders that took long or left unsorted lines.',
    'Keep it plain and short. No preamble.',
    '',
    '=== WHAT THE TOOL DOES TODAY (its README) ===',
    '',
    readme.trim(),
    '',
    ...skills.flatMap((skill) => [`=== RULE FILE: ${skill.name} ===`, '', skill.text.trim(), '']),
    '=== REVIEW SESSIONS WITH TOOL NOTES ===',
    '',
    ...(reports.length === 0 ? ['None.'] : reports.map((report) => report.trim()).flatMap((report) => [report, '', '---', ''])),
  ].join('\n')
