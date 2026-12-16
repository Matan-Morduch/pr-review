import type { DesignBoard, Slice, WorkItem } from './work'

export const REVIEW_PARTS = ['spec', 'design', 'tasks', 'split'] as const
export type ReviewPart = (typeof REVIEW_PARTS)[number]
export type PartPrints = Record<ReviewPart, string>
export const PART_LABEL: Record<ReviewPart, string> = { spec: 'Spec', design: 'Design', tasks: 'Tasks', split: 'Work split' }

export interface PlanFiles {
  spec: string
  plan: string
  tasks: string
  split: string
}
export interface FilePrints {
  at: string
  spec: string
  tasks: string
  split: string
}
export interface PlanReviewState {
  // A build that started before reviews existed waits for this one; one started with an approval never waits again, as its lead edits tasks.md while it builds.
  openedAt: string | null
  marks: Partial<Record<ReviewPart, { at: string; print: string }>>
  asks: Partial<Record<ReviewPart, { at: string; text: string; print: string }>>
  approval: { at: string; prints: PartPrints } | null
}

export type PartState = 'unread' | 'good' | 'asked' | 'changed'
export interface PlanReview {
  state: 'none' | 'launched' | 'reviewing' | 'approved'
  parts: Record<ReviewPart, PartState>
  reviewed: number
  approvedAt: string | null
}

type Reviewed = Pick<WorkItem, 'kind' | 'slices' | 'launch' | 'design' | 'planReview' | 'planPrints'>

export const hashText = (text: string): string => {
  let first = 0xdeadbeef
  let second = 0x41c6ce57
  for (let at = 0; at < text.length; at++) {
    const code = text.charCodeAt(at)
    first = Math.imul(first ^ code, 2654435761)
    second = Math.imul(second ^ code, 1597334677)
  }
  first = Math.imul(first ^ (first >>> 16), 2246822507) ^ Math.imul(second ^ (second >>> 13), 3266489909)
  second = Math.imul(second ^ (second >>> 16), 2246822507) ^ Math.imul(first ^ (first >>> 13), 3266489909)
  return (second >>> 0).toString(16).padStart(8, '0') + (first >>> 0).toString(16).padStart(8, '0')
}

const designPrint = (boards: readonly DesignBoard[]) => hashText(JSON.stringify(boards.map(({ name, title, file }) => [name, title, file])))
const slicesPrint = (slices: readonly Slice[]) => hashText(JSON.stringify(slices.map(({ id, title, dependsOn }) => [id, title, dependsOn])))

export const filePrintsOf = (files: PlanFiles, at: string): FilePrints => ({ at, spec: hashText(files.spec), tasks: hashText(`${files.plan}\n\0\n${files.tasks}`), split: hashText(files.split) })

// A file part nobody has read yet since the app knew about reviews is unknown, and unknown never counts as changed.
export const printsOf = (item: Reviewed): Partial<PartPrints> => {
  const files = item.planPrints
  return {
    ...(files ? { spec: files.spec, tasks: files.tasks } : {}),
    design: designPrint(item.design),
    split: hashText(`${files?.split ?? ''}|${slicesPrint(item.slices)}`),
  }
}

const same = (known: string | undefined, print: string) => known === undefined || known === print

const EMPTY: PlanReviewState = { openedAt: null, marks: {}, asks: {}, approval: null }
const stateOf = (item: Reviewed): PlanReviewState => ({ ...EMPTY, ...(item.planReview ?? {}) })

const partState = (review: PlanReviewState, prints: Partial<PartPrints>, part: ReviewPart): PartState => {
  const mark = review.marks[part]
  const ask = review.asks[part]
  if (ask && (!mark || ask.at > mark.at)) return same(prints[part], ask.print) ? 'asked' : 'changed'
  if (!mark) return 'unread'
  return same(prints[part], mark.print) ? 'good' : 'changed'
}

const noParts = Object.fromEntries(REVIEW_PARTS.map((part) => [part, 'unread'])) as Record<ReviewPart, PartState>

export const planReview = (item: Reviewed): PlanReview => {
  if (item.kind !== 'ticket' || item.slices.length === 0) return { state: 'none', parts: noParts, reviewed: 0, approvedAt: null }
  const review = stateOf(item)
  if (item.launch && (!review.openedAt || review.approval)) return { state: 'launched', parts: noParts, reviewed: 0, approvedAt: null }
  const prints = printsOf(item)
  const parts = Object.fromEntries(REVIEW_PARTS.map((part) => [part, partState(review, prints, part)])) as Record<ReviewPart, PartState>
  const reviewed = REVIEW_PARTS.filter((part) => parts[part] === 'good').length
  const approval = review.approval
  const approved = approval !== null && reviewed === REVIEW_PARTS.length && REVIEW_PARTS.every((part) => same(prints[part], approval.prints[part]))
  return { state: approved ? 'approved' : 'reviewing', parts, reviewed, approvedAt: approved ? approval.at : null }
}

export const reviewLine = (review: PlanReview): string => {
  const changed = REVIEW_PARTS.filter((part) => review.parts[part] === 'changed')
  const progress = `${review.reviewed} of ${REVIEW_PARTS.length} reviewed`
  return changed.length > 0 ? `${progress} · ${changed.map((part) => PART_LABEL[part]).join(', ')} changed since you looked` : progress
}

export const planBlock = (item: Reviewed): string | null => {
  const review = planReview(item)
  if (review.state !== 'reviewing') return null
  if (review.reviewed === REVIEW_PARTS.length) return 'Approve the plan first: every part looks good, but the build waits for your approval.'
  return `Review the plan first (${reviewLine(review)}): the build waits until you approve it.`
}

const withReview = <T extends Reviewed>(item: T, change: (review: PlanReviewState) => PlanReviewState): T => ({ ...item, planReview: change(stateOf(item)) })

export const refreshedPrints = <T extends Reviewed>(item: T, files: PlanFiles, at: string): T => ({ ...item, planPrints: filePrintsOf(files, at) })

export const openReview = <T extends Reviewed>(item: T, at: string): T => withReview(item, (review) => ({ ...review, openedAt: review.openedAt ?? at, approval: null }))

export const markPart = <T extends Reviewed>(item: T, part: ReviewPart, at: string): T =>
  withReview(item, (review) => ({ ...review, marks: { ...review.marks, [part]: { at, print: printsOf(item)[part] ?? '' } } }))

export const askPart = <T extends Reviewed>(item: T, part: ReviewPart, text: string, at: string): T =>
  withReview(item, (review) => {
    const { [part]: _dropped, ...marks } = review.marks
    return { ...review, marks, asks: { ...review.asks, [part]: { at, text, print: printsOf(item)[part] ?? '' } }, approval: null }
  })

export const approvePlan = <T extends Reviewed>(item: T, at: string): T => {
  const review = planReview(item)
  if (review.state === 'none' || review.state === 'launched') throw new Error('There is no plan to approve')
  if (review.reviewed < REVIEW_PARTS.length) throw new Error(`Mark every part first: ${reviewLine(review)}`)
  const prints = printsOf(item)
  return withReview(item, (state) => ({ ...state, approval: { at, prints: Object.fromEntries(REVIEW_PARTS.map((part) => [part, prints[part] ?? ''])) as PartPrints } }))
}

const FILE_OF: Record<ReviewPart, string> = { spec: 'spec.md', design: 'the design as you read it (it is read-only: change the spec where it should follow the design differently)', tasks: 'plan.md and tasks.md', split: 'work-split.md and the slices' }

export const askText = (part: ReviewPart, text: string): string =>
  [`Matan reviews the plan before the build. He asks for changes to the ${PART_LABEL[part].toLowerCase()} part, ${FILE_OF[part]}:`, '', text.trim(), '', 'Change the files so they follow his request, keep the other documents consistent with it, and say in a few lines what you changed. If the slices change, answer with the whole new slices list.'].join('\n')
