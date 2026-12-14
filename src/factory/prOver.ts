import { contextNumbersOf, sectionProgress } from '../review/sections'
import type { Section } from '../review/types'
import type { ParsedDiff } from '../lib/diff'
import { type ViewedState, viewedOf } from '../lib/viewed'
import type { InboxRule } from './inboxTypes'

// What a pull request still offers once GitHub has merged or closed it. Every page and every timer asks here.

export type PrEnd = 'merged' | 'closed'

export const endOf = (state: string | null | undefined): PrEnd | null => (state === 'merged' || state === 'closed' ? state : null)

// GitHub keeps calling a closed PR a draft when it was one, so the end is read first.
export const stateFromGithub = (pr: { merged: boolean; draft: boolean; state: string }): string => (pr.merged ? 'merged' : pr.state === 'closed' ? 'closed' : pr.draft ? 'draft' : pr.state)

export interface PrOffer {
  end: PrEnd | null
  // Anything that starts, steers or ends a review: order, place, pre-review, add to review, send, approve, merge, update.
  review: boolean
  // Why a request that was never sent stays unsent.
  unsent: string
}

export const offerOf = (state: string | null | undefined): PrOffer => {
  const end = endOf(state)
  return { end, review: end === null, unsent: end === null ? 'not sent yet' : `never sent: the PR was ${end} first` }
}

export const OPEN_OFFER = offerOf('open')

// About the app's own work, not about this PR: the daily check that a fold hid nothing, and a teammate who writes after the merge.
const AFTER_THE_END: ReadonlySet<InboxRule> = new Set(['fold-audit', 'teammate-comment'])
export const mayAsk = (rule: InboxRule, state: string | null | undefined): boolean => endOf(state) === null || AFTER_THE_END.has(rule)

/* ---------- steps of an order the branch moved on from ---------- */

export const hasNoLinesLeft = (step: Section, diffs: ReadonlyMap<string, ParsedDiff>): boolean => sectionProgress(step, diffs, {}).total === 0 && contextNumbersOf(step).size === 0

export const changedLater = (offer: PrOffer, steps: readonly Section[] | null, diffs: ReadonlyMap<string, ParsedDiff>): ReadonlySet<string> =>
  new Set(offer.review ? [] : (steps ?? []).filter((step) => hasNoLinesLeft(step, diffs)).map((step) => step.id))

// Changed lines you have not read and no step shows. They are only said, so that reading the steps does not look like reading all of it.
export const linesInNoStep = (steps: readonly Section[], diffs: ReadonlyMap<string, ParsedDiff>, viewed: ViewedState): number => {
  let count = 0
  for (const [path, diff] of diffs) {
    const shown = new Set(steps.flatMap((step) => step.keys[path] ?? []))
    const seen = viewedOf(viewed, path)
    count += diff.lines.filter((line) => line.kind !== 'ctx' && !shown.has(line.key) && !seen.has(line.key)).length
  }
  return count
}

/* ---------- the state bar ---------- */

export interface Ending {
  by: string | null
  ago: string | null
  into: string
}

export interface DemoFact {
  state: 'waiting' | 'on-demo' | 'blocked' | 'gave-up'
  note: string
}

export const demoText = (demo: DemoFact | null | undefined): string =>
  !demo ? '' : demo.state === 'on-demo' ? 'on demo' : demo.state === 'waiting' ? 'on its way to demo' : `not on demo: ${demo.note}`

export const endingText = (end: PrEnd, ending: Ending | null | undefined, demo: DemoFact | null | undefined): string =>
  end === 'merged'
    ? [[ending?.by && `by ${ending.by}`, ending?.ago].filter(Boolean).join(' '), ending && `into ${ending.into}`, demoText(demo)].filter(Boolean).join(' · ')
    : ['closed without merging', ending?.ago].filter(Boolean).join(' · ')
