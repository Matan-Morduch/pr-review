import { marksByStep } from '../review/answerMarks'
import { useSeenAnswers } from '../review/seenAnswers'
import { AnswerDot } from './AnswerDot'
import type { CSSProperties } from 'react'
import { DotFillIcon } from '@primer/octicons-react'
import { depthsOf } from '../review/sections'
import type { Review } from '../review/useReview'
import type { TypeIndexState } from '../review/typeIndex'
import { useOffer } from './pr/useOffer'
import { CodeName } from './CodeName'
import { OrderProgress } from './OrderProgress'
import { noStepsText } from '../factory/prWords'
import { FoldedSteps, StepTag } from '../factory/review/StepTags'
import type { StepsView } from '../factory/review/useSteps'

interface Props {
  review: Review
  progressOf: (sectionId: string) => { done: number; total: number }
  expectedOrderMs: number
  hasOrderHistory: boolean
  onPick: (id: string) => void
  typeIndex: TypeIndexState
  steps: StepsView
  // A merged PR only: steps with no line in the final diff, and unread lines that are in no step.
  later: ReadonlySet<string>
  inNoStep: number
  onFiles: () => void
  // Changed lines you have not viewed, in steps or not.
  left: number
}

export const ReviewSidebar = ({
  review,
  progressOf,
  expectedOrderMs,
  hasOrderHistory,
  onPick,
  typeIndex,
  steps,
  later,
  inNoStep,
  onFiles,
  left,
}: Props) => {
  const offer = useOffer()
  const { cycle, sections, section, busy } = review
  const stepIds = new Set((sections ?? []).map((candidate) => candidate.id))
  const stepOfComment = (comment: { sectionId: string | null; path: string | null; lineKey: string | null }) =>
    comment.sectionId !== null && stepIds.has(comment.sectionId)
      ? comment.sectionId
      : ((sections ?? []).find((candidate) => comment.path !== null && comment.lineKey !== null && candidate.keys[comment.path]?.includes(comment.lineKey))?.id ?? null)
  const commentsByStep = new Map<string, number>()
  for (const comment of cycle?.comments ?? []) {
    const step = stepOfComment(comment)
    if (step !== null) commentsByStep.set(step, (commentsByStep.get(step) ?? 0) + 1)
  }
  const commentsIn = (sectionId: string) => commentsByStep.get(sectionId) ?? 0
  const seen = useSeenAnswers()
  const answers = marksByStep(review.state.questions, sections ?? [], seen)
  const depths = depthsOf(sections ?? [])
  const countOf = (sectionId: string) => {
    const { done, total } = progressOf(sectionId)
    return offer.review && !later.has(sectionId) && done < total ? `${done}/${total}` : ''
  }
  // The widest count makes the column, so the tags before it line up too.
  const countWidth = Math.max(0, ...(sections ?? []).map((candidate) => countOf(candidate.id).length))

  return (
    <div className="review-side">
      {busy && review.run?.kind === 'order' && <OrderProgress run={review.run} expectedMs={expectedOrderMs} hasHistory={hasOrderHistory} />}
      {offer.review && review.orderBlocked && !busy && (
        <div className="review-hint order-blocked">
          <div>This Claude session is in use on its machine, so the order could not start.</div>
          <div className="carry-row">
            <button className="btn" onClick={() => review.retryOrder(false)}>
              Try again
            </button>
            <button className="btn" onClick={() => review.retryOrder(true)} title="Starts a fresh Claude session for this PR. It does not remember the earlier conversation; the order rules and the lines are sent again in full.">
              Order in a new session
            </button>
            <button className="link-button" onClick={review.dismissOrderBlocked}>
              Dismiss
            </button>
          </div>
        </div>
      )}
      {depths.size > 0 && typeIndex.status === 'unavailable' && (
        <div className="muted review-hint">
          <span title={typeIndex.reason ?? undefined}>Go to declaration finds by name only here.</span>{' '}
          <button className="link-button" onClick={typeIndex.retry}>
            Try again
          </button>
        </div>
      )}

      {depths.size === 0 && !(busy && review.run?.kind === 'order') && <div className="muted review-hint">{noStepsText(left, offer.end)}</div>}
      {depths.size > 0 && inNoStep > 0 && (
        <div className="muted review-hint">
          {inNoStep} changed line{inNoStep === 1 ? ' is' : 's are'} in no step.{' '}
          <button className="link-button" onClick={onFiles}>
            See all files
          </button>
        </div>
      )}

      <ul className="tree" style={{ '--count': `${countWidth}ch` } as CSSProperties}>
        {(sections ?? []).filter((item) => !steps.isFolded(item.id)).map((item) => {
          const { done, total } = progressOf(item.id)
          const comments = commentsIn(item.id)
          const isLater = later.has(item.id)
          return (
            <li key={item.id}>
              <button
                className={`tree-row section-row${section?.id === item.id ? ' section-on' : ''}${isLater || done === total ? ' tree-done' : ''}`}
                style={{ '--depth': depths.get(item.id) ?? 0 } as CSSProperties}
                onClick={() => onPick(item.id)}
                title={item.why}
              >
                <span className="pr-step-mark" aria-hidden="true">
                  {isLater ? '–' : done === total ? '✓' : section?.id === item.id ? '●' : '○'}
                </span>
                <span className="tree-name"><CodeName text={item.title} /></span>
                <StepTag judgement={steps.of(item.id)} isShort />
                {offer.review && item.changedSinceLastCycle && (
                  <span className="pending" title="Changed since the previous cycle">
                    <DotFillIcon size={12} />
                  </span>
                )}
                <AnswerDot mark={answers.get(item.id)} />
                {comments > 0 && <span className="counter">{comments}</span>}
                {isLater && <span className="tree-count">changed later</span>}
                {countWidth > 0 && !isLater && <span className="tree-count">{countOf(item.id)}</span>}
              </button>
            </li>
          )
        })}
      </ul>
      <FoldedSteps steps={steps} current={section?.id ?? null} onPick={onPick} />
    </div>
  )
}
