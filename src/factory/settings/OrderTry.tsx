import { type CSSProperties, useState } from 'react'
import { draftId, draftText, writeDraft } from '../../lib/drafts'
import type { RulePart } from '../../review/orderRules'
import type { OrderTryView, TriedStep } from '../../review/orderTry'
import { call, useResource } from '../shell/api'
import { Btn, Problem } from '../ui/kit'

const PR_DRAFT = draftId('order-rules', 'try-pr')
const time = (iso: string) => new Date(iso).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })

const Steps = ({ steps }: { steps: TriedStep[] }) => (
  <ol className="sf-order-try-steps" aria-label="Steps of the try">
    {steps.map((step, at) => (
      <li key={at} style={{ '--depth': Math.min(step.depth, 6) } as CSSProperties}>
        <div className="sf-order-try-head">
          {step.tag && <span className={`sf-tag ${step.tag === 'logic' ? 'logic' : ''}`.trim()}>{step.tag}</span>}
          <b>{step.title}</b>
        </div>
        {step.what && <span className="sf-muted sf-small">{step.what}</span>}
        <span className="sf-order-try-files">{step.files.join(' · ')}</span>
      </li>
    ))}
  </ol>
)

const Result = ({ tried }: { tried: OrderTryView }) => {
  if (tried.state === 'none') return null
  const head = `Last try: ${tried.pr}, started ${time(tried.startedAt)}.`
  if (tried.state === 'running') return <p className="sf-muted">{head} Claude is making the order. This takes a few minutes; you can close this window and come back.</p>
  if (tried.state === 'failed')
    return (
      <>
        <p className="sf-muted">{head}</p>
        <Problem>{tried.error}</Problem>
      </>
    )
  return (
    <>
      <p className="sf-muted">
        {head} {tried.steps.length === 1 ? '1 step' : `${tried.steps.length} steps`}
        {tried.current === null ? '.' : `; the current order of this pull request has ${tried.current}.`} Nothing was changed on the pull request.
      </p>
      <Steps steps={tried.steps} />
    </>
  )
}

// In the rules editor: an order made with the text as it is now, saved or not, shown here and never applied.
export const OrderTry = ({ part, text, typesFirst }: { part: RulePart; text: string; typesFirst: boolean }) => {
  const tried = useResource<OrderTryView>('/order-rules/try', 30_000)
  const [pr, setPr] = useState(() => draftText(PR_DRAFT) ?? '')
  const running = tried.data?.state === 'running'
  const start = async () => {
    await call('/order-rules/try', { pr: pr.trim(), part, text, typesFirst })
    await tried.reload()
  }
  return (
    <section className="sf-order-try" aria-label="Try on a pull request">
      <b>Try on a pull request</b>
      <p className="sf-muted sf-small">Claude makes an order with the text above, in a copy of the pull request’s Claude session. The order of the pull request stays as it is.</p>
      <div className="sf-order-try-ask">
        <input
          aria-label="Pull request number"
          inputMode="numeric"
          placeholder="Number, like 14738"
          value={pr}
          onChange={(event) => {
            setPr(event.target.value)
            writeDraft(PR_DRAFT, event.target.value)
          }}
        />
        <Btn onClick={start} disabled={pr.trim() === '' || text.trim() === '' || running} busyText="Starting…">
          Try
        </Btn>
      </div>
      {tried.data && <Result tried={tried.data} />}
    </section>
  )
}
