import { parseJobResult } from '../hub/jobs'
import { featureId } from './ids'
import type { ItemMarks } from './itemWorld'
import { ownerName } from '../lib/owner'

export interface DemoCheckChoice {
  on: boolean
  at: string
  why: string
}

export interface DemoCheckAdvice {
  on: boolean
  why: string
}

export interface VerifySkip {
  at: string
  why: string
  by: 'you' | 'setting'
}

export interface DemoCheck {
  on: boolean
  chosen: DemoCheckChoice | null
  advice: DemoCheckAdvice | null
}

type SkipMarks = Pick<ItemMarks, 'featureChecks' | 'skippedChecks' | 'skipNotes'>

// Claude's suggestion is only shown: the check stays on until the owner turns it off.
export const demoCheckOf = (marks: SkipMarks, ticket: string, advice: DemoCheckAdvice | null): DemoCheck => {
  const chosen = marks.featureChecks?.[featureId(ticket)] ?? null
  return { on: chosen ? chosen.on : true, chosen, advice }
}

const later = (left: string, right: string) => (Date.parse(left) >= Date.parse(right) ? left : right)

// A skip counts for what was merged before it; a PR merged later is checked again.
export const verifySkipOf = (marks: SkipMarks, ticket: string, mergedAt: string | null): VerifySkip | null => {
  if (mergedAt === null) return null
  const key = featureId(ticket)
  const chosen = marks.featureChecks?.[key]
  if (chosen && !chosen.on) return { at: later(mergedAt, chosen.at), why: chosen.why, by: 'setting' }
  const skippedAt = marks.skippedChecks?.[key]
  if (skippedAt && Date.parse(skippedAt) >= Date.parse(mergedAt)) return { at: skippedAt, why: marks.skipNotes?.[key] ?? '', by: 'you' }
  return null
}

export const featureDoneUnlessSkipped = <Done extends { at: string }>(done: Done | null, marks: SkipMarks, ticket: string): Done | null => (done && verifySkipOf(marks, ticket, done.at) ? null : done)

export const skipKeyOf = (item: { id: string; kind: string; ticket: string | null; workId: string | null }): string =>
  item.kind === 'feature' && item.ticket ? featureId(item.ticket) : item.workId ? `work:${item.workId}` : item.id

export const skipEvent = (kind: string, why: string): string => (kind === 'feature' ? `Skipped the test of the whole feature on demo${why ? `: ${why}` : ''}` : 'Skipped the test on demo')

export const choiceEvent = (on: boolean, why: string): string => `Test the whole feature on demo: ${on ? 'On' : 'Off'}${why ? ` · ${why}` : ''}`

export const skipText = (skip: VerifySkip): string => (skip.by === 'setting' ? `Verify skipped: the test on demo is Off${skip.why ? ` · ${skip.why}` : ''}` : `Verify skipped${skip.why ? `: ${skip.why}` : ''}`)

export const parseDemoCheckAdvice = (answer: string): DemoCheckAdvice | null => {
  const found = parseJobResult(answer)?.demoCheck
  if (typeof found !== 'object' || found === null) return null
  const { on, why } = found as { on?: unknown; why?: unknown }
  return typeof on === 'boolean' ? { on, why: typeof why === 'string' ? why.trim().slice(0, 300) : '' } : null
}

export const DEMO_CHECK_ASK = () =>
  `In that line, "demoCheck" is your suggestion whether the whole feature should be dev tested on demo once all its PRs are merged: "on" true or false, "why" one short line. Suggest false only when nothing a user can see or do changes (for example a backend refactor with no behavior change). ${ownerName()} decides; it is only a suggestion.`
