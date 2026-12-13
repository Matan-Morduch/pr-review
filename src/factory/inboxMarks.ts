import type { DeskCandidate, DeskMarks } from '../hub/desk'
import { sigOf } from '../hub/desk'
import { clampSnooze } from '../hub/snooze'
import type { InboxMark, InboxMarks, InboxRow, SnoozedRow } from './inboxTypes'

export class InboxMarkError extends Error {}

export type MarkAction = 'clear' | 'unclear' | 'snooze' | 'unsnooze' | 'mute' | 'unmute'

export interface MarkRequest {
  key: string
  action: MarkAction
  signature?: string
  until?: string
  untilWhat?: 'time' | 'change' | 'replies'
}

const KEEP_MS = 60 * 24 * 60 * 60 * 1000

export const snoozeOf = (row: InboxRow, mark: InboxMark | undefined, now: number): Pick<SnoozedRow, 'until' | 'untilWhat'> | null => {
  const snoozed = mark?.snoozed
  if (!snoozed) return null
  if ('until' in snoozed) return Date.parse(snoozed.until) > now ? { until: snoozed.until, untilWhat: 'time' } : null
  if ('replies' in snoozed) return snoozed.replies === (row.replies ?? '') ? { until: null, untilWhat: 'replies' } : null
  return snoozed.change === row.signature ? { until: null, untilWhat: 'change' } : null
}

export const splitRows = (rows: readonly InboxRow[], stored: InboxMarks, now: number): { shown: InboxRow[]; snoozed: SnoozedRow[]; muted: InboxRow[] } => {
  const shown: InboxRow[] = []
  const snoozed: SnoozedRow[] = []
  const muted: InboxRow[] = []
  for (const row of rows) {
    const mark = stored.marks[row.key]
    const later = snoozeOf(row, mark, now)
    if (row.mutable && stored.muted[row.item]) muted.push(row)
    else if (mark?.cleared === row.signature) continue
    else if (later) snoozed.push({ ...row, ...later })
    else shown.push(row)
  }
  return { shown, snoozed, muted }
}

const prune = (marks: Record<string, InboxMark>, now: number): Record<string, InboxMark> =>
  Object.fromEntries(Object.entries(marks).filter(([, mark]) => (mark.cleared !== undefined || mark.snoozed !== undefined) && now - Date.parse(mark.at) < KEEP_MS))

export const withMark = (stored: InboxMarks, row: InboxRow, request: MarkRequest, now: Date): InboxMarks => {
  const before: InboxMark = stored.marks[row.key] ?? { at: '' }
  // What you saw, not what it became since: a row that changed while you looked comes back.
  const signature = request.signature ?? row.signature
  const put = (mark: InboxMark): InboxMarks => ({ ...stored, marks: prune({ ...stored.marks, [row.key]: { ...mark, at: now.toISOString() } }, now.getTime()) })
  switch (request.action) {
    case 'clear':
      // A stopped merge never leaves quietly: it waits under Later, where it is counted.
      return put(row.mutable ? { at: '', cleared: signature } : { ...before, snoozed: { change: signature } })
    case 'unclear':
      return put({ ...before, cleared: undefined })
    case 'unsnooze':
      return put({ ...before, snoozed: undefined })
    case 'snooze': {
      if (request.untilWhat === 'change') return put({ ...before, snoozed: { change: signature } })
      if (request.untilWhat === 'replies') return put({ ...before, snoozed: { replies: row.replies ?? '' } })
      const until = request.until ? clampSnooze(new Date(request.until), now) : null
      if (!until) throw new InboxMarkError('Snooze until when?')
      return put({ ...before, snoozed: { until: until.toISOString() } })
    }
    case 'mute':
      if (!row.mutable) throw new InboxMarkError('A stopped merge cannot be muted, only snoozed')
      return { ...stored, muted: { ...stored.muted, [row.item]: now.toISOString() } }
    case 'unmute': {
      const { [row.item]: _gone, ...muted } = stored.muted
      return { ...stored, muted }
    }
  }
}

// The Desk marks an item by what it said at that moment. They are read once, when the Inbox first runs, and kept as Inbox marks:
// the Desk's note for a question never changes, so reading it for ever would also hide the next question.
export const carryDeskMarks = (stored: InboxMarks, rows: readonly InboxRow[], candidates: readonly DeskCandidate[], desk: DeskMarks, now: Date): InboxMarks => {
  const byKey = new Map(candidates.map((candidate) => [candidate.key, candidate]))
  const marks = { ...stored.marks }
  const at = now.toISOString()
  for (const row of rows) {
    const candidate = row.deskKey ? byKey.get(row.deskKey) : undefined
    const mark = row.deskKey ? desk.marks[row.deskKey] : undefined
    if (!candidate || !mark || marks[row.key]) continue
    const sig = sigOf(candidate)
    if (mark.snoozed && Date.parse(mark.snoozed) > now.getTime()) marks[row.key] = { at, snoozed: { until: mark.snoozed } }
    else if (mark.done === sig) marks[row.key] = { at, cleared: row.signature }
    else if (mark.ignored === sig) marks[row.key] = { at, snoozed: { change: row.signature } }
  }
  return { ...stored, marks, deskCarried: true }
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)

export const readMarks = (raw: unknown): InboxMarks => {
  const stored = isRecord(raw) ? raw : {}
  const marks = isRecord(stored.marks) ? Object.fromEntries(Object.entries(stored.marks).filter((entry): entry is [string, InboxMark] => isRecord(entry[1]) && typeof entry[1].at === 'string')) : {}
  const muted = isRecord(stored.muted) ? Object.fromEntries(Object.entries(stored.muted).filter((entry): entry is [string, string] => typeof entry[1] === 'string')) : {}
  return { marks, muted, deskCarried: stored.deskCarried === true }
}
