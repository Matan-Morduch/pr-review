import { WHOLE_FILE_KEY } from '../../lib/viewed'
import type { ParsedDiff } from '../../lib/diff'
import { UNSORTED_ID } from '../../review/sections'
import type { Section, StepTag } from '../../review/types'
import { FOLD_LABEL, type FoldKind, type Proof } from '../mechanical'
import { neverFoldRule, type ReviewSettings } from '../reviewSettings'

export type TagLabel = StepTag | 'claimed mechanical'

export interface Correction {
  title: string
  path: string
  was: StepTag
  at: string
}
export interface StoppedFold {
  at: string
  pr: string
  step: string
}
export type StoppedFolds = Partial<Record<FoldKind, StoppedFold>>

export interface StepJudgement {
  id: string
  tag: StepTag | null
  label: TagLabel | null
  folded: boolean
  fold: FoldKind | null
  /** What the proof found, or why the step stays open. */
  note: string | null
  /** You said "It has logic". */
  yours: boolean
}

// The id of a step changes with every order, its title and first file rarely do.
export const stepKey = (step: Pick<Section, 'title' | 'keys'>): string => `${step.title}|${Object.keys(step.keys).sort()[0] ?? ''}`

export const isFoldCandidate = (step: Section, settings: ReviewSettings, corrections: Readonly<Record<string, Correction>>): boolean =>
  step.tag === 'mechanical' && step.id !== UNSORTED_ID && settings.foldProven && !corrections[stepKey(step)] && !Object.keys(step.keys).some((path) => neverFoldRule(settings, path))

export interface JudgeInput {
  step: Section
  proof: Proof | null
  settings: ReviewSettings
  corrections: Readonly<Record<string, Correction>>
  stopped: StoppedFolds
  previousPaths?: Readonly<Record<string, string | null>>
}

export const judgeStep = ({ step, proof, settings, corrections, stopped, previousPaths = {} }: JudgeInput): StepJudgement => {
  const open = (over: Partial<StepJudgement>): StepJudgement => ({ id: step.id, tag: step.tag ?? null, label: step.tag ?? null, folded: false, fold: null, note: null, yours: false, ...over })
  if (corrections[stepKey(step)]) return open({ tag: 'logic', label: 'logic', yours: true, note: `Claude called it “${TAG_WORD[corrections[stepKey(step)].was]}”. You said it has logic.` })
  if (step.tag !== 'mechanical') return open({})
  const claimed = (note: string, fold: FoldKind | null = null) => open({ label: 'claimed mechanical', note, fold })
  const paths = Object.keys(step.keys).flatMap((path) => [path, ...(previousPaths[path] ? [previousPaths[path] as string] : [])])
  const kept = paths.map((path) => neverFoldRule(settings, path)).find((rule) => rule !== null)
  if (kept) return open({ note: `Code for ${kept.name} never folds.`, label: proof?.proven ? 'mechanical' : 'claimed mechanical', fold: proof?.proven ? proof.kind : null })
  if (!settings.foldProven) return claimed('Folding is off in Settings.')
  if (!proof) return claimed('The app has not checked it yet.')
  if (!proof.proven) return claimed(proof.why)
  if (stopped[proof.kind]) return claimed(`Folding a ${FOLD_LABEL[proof.kind]} is stopped, because one of them did change logic.`, proof.kind)
  return open({ label: 'mechanical', folded: true, fold: proof.kind, note: proof.note })
}

export interface LineCount {
  total: number
  read: number
  folded: number
  claimed: number
}

// What you read is what you marked. Folded lines you did open and mark count as read and not as folded.
export const countLines = (diffs: ReadonlyMap<string, ParsedDiff>, steps: readonly Section[], judgements: readonly StepJudgement[], isViewed: (path: string, key: string) => boolean): LineCount => {
  const count: LineCount = { total: 0, read: 0, folded: 0, claimed: 0 }
  const judgementOf = new Map(judgements.map((judgement) => [judgement.id, judgement]))
  const labelOf = new Map<string, StepJudgement>()
  for (const step of steps) for (const [path, keys] of Object.entries(step.keys)) for (const key of keys) if (judgementOf.has(step.id)) labelOf.set(`${path}|${key}`, judgementOf.get(step.id) as StepJudgement)
  for (const [path, diff] of diffs) {
    const keys = diff.lines.length === 0 ? [WHOLE_FILE_KEY] : diff.lines.filter((line) => line.kind !== 'ctx').map((line) => line.key)
    for (const key of keys) {
      count.total++
      const judgement = labelOf.get(`${path}|${key}`)
      if (isViewed(path, key)) count.read++
      else if (judgement?.folded) count.folded++
      else if (judgement?.label === 'claimed mechanical') count.claimed++
    }
  }
  return count
}

const plural = (count: number, word: string): string => `${count} ${word}${count === 1 ? '' : 's'}`

/** Files viewed, lines viewed and files left, on every PR, ordered or not; the folds join when there is an order. */
export const reviewProgress = (files: readonly { done: number; total: number }[], count?: LineCount): { text: string; share: number } => {
  const viewedFiles = files.filter((file) => file.done >= file.total).length
  const done = files.reduce((sum, file) => sum + file.done, 0)
  const total = files.reduce((sum, file) => sum + file.total, 0)
  const left = files.length - viewedFiles
  const parts = [
    left === 0 ? `All ${files.length} files viewed` : `${viewedFiles} of ${files.length} files viewed`,
    `${done} of ${total} lines`,
    left > 0 && `${plural(left, 'file')} left`,
    count && count.folded > 0 && `${plural(count.folded, 'line')} folded, no logic changed`,
    count && count.claimed > 0 && `${plural(count.claimed, 'line')} open, not proven`,
  ]
  return { text: parts.filter(Boolean).join(' · '), share: total > 0 ? done / total : 1 }
}

/** What a tag is called on the screen. The tags themselves are what Claude writes and what is saved. */
export const TAG_WORD: Record<TagLabel, string> = { logic: 'logic', plumbing: 'wiring', mechanical: 'no logic changed', 'claimed mechanical': 'no logic changed? not proven' }
export const tagWord = (tag: string): string => TAG_WORD[tag as TagLabel] ?? tag
export const SHORT_TAG_WORD: Record<TagLabel, string> = { ...TAG_WORD, mechanical: 'no logic', 'claimed mechanical': 'not proven' }

const TAG_MEANS: Record<TagLabel, string> = {
  logic: 'it decides something: read it closely',
  plumbing: 'it passes data along or wires things up, with no decisions in it',
  mechanical: 'renames, moves or generated code, proven to change nothing',
  'claimed mechanical': 'Claude says no logic changed. The app could not prove it, so the step stays open',
}

/** Who tagged the step, then what the tag means or what was found. */
export const tagLine = (judgement: StepJudgement): string => {
  const who = judgement.folded ? 'Folded' : judgement.yours ? 'Your tag' : "Claude's tag"
  const what = judgement.note || (judgement.label ? TAG_MEANS[judgement.label] : '')
  return what ? `${who} · ${what}` : who
}

export const readText = ({ total, read, folded, claimed }: LineCount): string =>
  [`You read ${read} of ${total} lines`, folded > 0 && `${plural(folded, 'line')} folded, no logic changed`, claimed > 0 && `${plural(claimed, 'line')} open, not proven`].filter(Boolean).join(' · ')

const MAX_NOTES = 10

/** What the next order learns from your corrections. */
export const withCorrections = (skill: string, corrections: readonly Correction[]): string => {
  const latest = [...corrections].sort((left, right) => right.at.localeCompare(left.at)).slice(0, MAX_NOTES)
  if (latest.length === 0) return skill
  const oneLine = (text: string) => text.replace(/\s+/g, ' ').slice(0, 160)
  return [skill.trimEnd(), '', '## Tags the reviewer corrected', '', 'These steps were tagged too lightly before. Tag a step like them `logic`.', '', ...latest.map((correction) => `- "${oneLine(correction.title)}" in ${oneLine(correction.path)} was tagged ${correction.was}; the reviewer said it is logic.`), ''].join('\n')
}
