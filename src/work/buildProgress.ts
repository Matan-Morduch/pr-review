import type { SliceSession } from './sessions'
import type { Slice } from './work'

export type MarkState = 'started' | 'pr' | 'done' | 'blocked'

export interface SliceMark {
  state: MarkState
  pr: number | null
  note: string
}

export interface BuildPr {
  number: number
  title: string
  url: string
  headRef: string
  draft: boolean
  state: 'open' | 'closed' | 'merged'
  status: string
}

export type RowState = 'waiting' | 'building' | 'stopped' | 'opening' | 'session' | 'failed' | 'pr' | 'review' | 'done' | 'merged' | 'blocked'

export interface BuildRow {
  slice: Slice
  state: RowState
  pr: BuildPr | null
  note: string
}

const SLICE_LINE = /^\[slice:([A-Za-z0-9._-]{1,20})\][ \t]*(started|pr|done|blocked)\b[ \t:#-]*(.*)$/gm

export const sliceMarks = (texts: readonly string[]): Record<string, SliceMark> => {
  let marks: Record<string, SliceMark> = {}
  for (const text of texts)
    for (const [, id, state, rest] of text.matchAll(SLICE_LINE)) {
      const number = state === 'pr' ? Number(/^(\d+)/.exec(rest)?.[1] ?? NaN) : NaN
      const note = (state === 'pr' ? rest.replace(/^\d+/, '') : rest).trim().slice(0, 200)
      marks = mergeMarks(marks, { [id]: { state: state as MarkState, pr: Number.isFinite(number) ? number : null, note } })
    }
  return marks
}

export const mergeMarks = (older: Record<string, SliceMark>, newer: Record<string, SliceMark>): Record<string, SliceMark> => {
  const merged = { ...older }
  for (const [id, mark] of Object.entries(newer)) merged[id] = { ...mark, pr: mark.pr ?? older[id]?.pr ?? null }
  return merged
}

const namesSlice = (text: string, id: string) => new RegExp(`(^|[^a-z0-9])${id.toLowerCase().replace(/[.]/g, '\\.')}([^a-z0-9]|$)`).test(text.toLowerCase())

const prOf = (slice: Slice, mark: SliceMark | undefined, prs: readonly BuildPr[]): BuildPr | null =>
  (mark?.pr != null ? prs.find((pr) => pr.number === mark.pr) : undefined) ?? prs.find((pr) => namesSlice(pr.title, slice.id) || namesSlice(pr.headRef, slice.id)) ?? null

const SESSION_ROW = { opening: 'opening', open: 'session', failed: 'failed' } as const

export const buildRows = (slices: readonly Slice[], marks: Record<string, SliceMark>, prs: readonly BuildPr[], running: boolean, sessions: Record<string, SliceSession> = {}): BuildRow[] => {
  const anyStarted = Object.values(marks).some((mark) => mark.state === 'started')
  let guessed = anyStarted
  return slices.map((slice) => {
    const mark = marks[slice.id]
    const pr = prOf(slice, mark, prs)
    const note = mark?.note ?? ''
    if (pr?.state === 'merged') return { slice, state: 'merged', pr, note }
    if (mark?.state === 'blocked') return { slice, state: 'blocked', pr, note }
    if (mark?.state === 'done') return { slice, state: pr ? 'review' : 'done', pr, note }
    if (pr) return { slice, state: 'pr', pr, note }
    const session = sessions[slice.id]
    if (mark?.state === 'started' && !running && session) return { slice, state: SESSION_ROW[session.state], pr, note: session.note }
    if (mark?.state === 'started') return { slice, state: running ? 'building' : 'stopped', pr, note }
    if (running && !guessed) {
      guessed = true
      return { slice, state: 'building', pr, note }
    }
    return { slice, state: 'waiting', pr, note }
  })
}

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`

export const buildSummary = (rows: readonly BuildRow[]): string => {
  const done = rows.filter((row) => row.state === 'review' || row.state === 'done' || row.state === 'merged').length
  const review = rows.filter((row) => row.state === 'review').length
  const open = rows.filter((row) => row.pr?.state === 'open').length
  const blocked = rows.filter((row) => row.state === 'blocked').length
  return [`${done} of ${rows.length} done`, review > 0 ? `${review} ready for your review` : '', open > 0 ? plural(open, 'PR') + ' open' : '', blocked > 0 ? `${blocked} blocked` : ''].filter(Boolean).join(' · ')
}

export const startedMarks = (started: readonly string[]): Record<string, SliceMark> => Object.fromEntries(started.map((id) => [id, { state: 'started' as const, pr: null, note: '' }]))

export const waitsFor = (rows: readonly BuildRow[], index: number, stacked: boolean): string =>
  stacked ? (rows[index - 1]?.slice.id ?? '') : rows[index].slice.dependsOn.join(', ')

const FINISHED: readonly RowState[] = ['review', 'done', 'merged']

export const unfinished = (rows: readonly BuildRow[]): string[] => rows.filter((row) => !FINISHED.includes(row.state)).map((row) => row.slice.id)
