import { useReducer } from 'react'
import { Btn, Pill } from '../ui/kit'
import { ASKED_LINE, FIRST_LINE, LINES, type Move, played, type Practice, readPractice, START, SUGGESTED, tasksOf } from './practice'
import { Continue, Frame, type StepProps } from './parts'

const KEY = 'pr-review.setup-practice'

const readKept = (): Practice => {
  try {
    return readPractice(JSON.parse(window.sessionStorage.getItem(KEY) ?? 'null'))
  } catch {
    return START
  }
}
const keep = (state: Practice | null) => {
  try {
    if (state) window.sessionStorage.setItem(KEY, JSON.stringify(state))
    else window.sessionStorage.removeItem(KEY)
  } catch {
    // Without storage the practice only starts again on reload.
  }
}
const kept = (state: Practice, move: Move): Practice => {
  const after = played(state, move)
  keep(after)
  return after
}

export const PracticeStep = ({ next }: StepProps) => {
  const [state, move] = useReducer(kept, undefined, readKept)
  const { asked, requests, isViewed, isSent, text } = state
  const leave = async (skipped: boolean) => {
    await next({ practice: skipped })
    if (!skipped) keep(null)
  }
  const isEmpty = text.trim() === ''
  const added = requests.includes(SUGGESTED)
  return (
    <Frame
      title="Try a review"
      sub="A made-up pull request. Nothing here reaches GitHub, Linear or Claude."
      video="review"
      foot={
        isSent ? (
          <Continue onClick={() => leave(false)}>Open Work</Continue>
        ) : (
          <Btn look="ghost" onClick={() => leave(true)}>
            Skip practice
          </Btn>
        )
      }
    >
      <ol className="su-tasks" aria-label="What to try">
        {tasksOf(state).map((task, position) => (
          <li key={task.name} className={task.done ? 'done' : undefined}>
            <span aria-hidden="true">{task.done ? '✓' : position + 1}</span> {task.name}
            {task.done && <span className="sf-hidden"> (done)</span>}
          </li>
        ))}
      </ol>
      <section className="su-review" aria-label="Practice pull request">
        <div className="su-row-head">
          <div className="su-row-text">
            <b>
              Return an ad-hoc invoice <code>#101</code>
            </b>
            <span className="sf-muted">
              Step 1 of 1 · ReturnHandler.Handle · {isViewed ? LINES.length : 0} of {LINES.length} lines viewed
            </span>
          </div>
          <div className="su-row-end">
            {isSent ? (
              <Pill tone="done">Claude answered</Pill>
            ) : isViewed ? (
              <Btn look="primary" onClick={() => move({ do: 'send' })}>
                Send review{requests.length > 0 && ` (${requests.length})`}
              </Btn>
            ) : (
              asked !== null && (
                <Btn look="primary" onClick={() => move({ do: 'view' })}>
                  Viewed, next step
                </Btn>
              )
            )}
          </div>
        </div>
        {isViewed ? (
          <p className="su-folded sf-muted">{LINES.length} viewed lines, folded away. They stay folded until the code changes.</p>
        ) : (
          <div className="su-code" role="region" aria-label="Changed lines" tabIndex={0}>
            {LINES.map((line, position) => (
              <div key={line} className={FIRST_LINE + position === ASKED_LINE ? 'asked' : undefined}>
                <span className="su-number">{FIRST_LINE + position}</span>
                <code>+ {line}</code>
              </div>
            ))}
          </div>
        )}
        <div className="su-talk">
          {asked === null && (
            <>
              <label htmlFor="su-question" className="sf-muted">
                On line {ASKED_LINE}. Ask now gets an answer at once and changes nothing. Request a change waits for Send review; then Claude changes the code.
              </label>
              <input id="su-question" type="text" value={text} onChange={(event) => move({ do: 'type', text: event.target.value })} onKeyDown={(event) => event.key === 'Enter' && !event.nativeEvent.isComposing && move({ do: 'ask' })} />
              <div className="su-buttons">
                <Btn look="primary" disabled={isEmpty} onClick={() => move({ do: 'ask' })}>
                  Ask now
                </Btn>
                <Btn disabled={isEmpty} onClick={() => move({ do: 'request' })}>
                  Request a change
                </Btn>
              </div>
            </>
          )}
          {asked !== null && (
            <>
              <b>{asked}</b>
              <p>
                <b className="su-claude">Claude</b> When Save fails, nothing tells the caller: the error is dropped.
              </p>
              <div className="su-suggests">
                <span>
                  <b>Claude suggests</b> {SUGGESTED}
                </span>
                {added ? (
                  <span className="sf-muted">Change requested</span>
                ) : (
                  !isSent && <Btn onClick={() => move({ do: 'suggested' })}>Request this change</Btn>
                )}
              </div>
            </>
          )}
          {requests
            .filter((request) => request !== SUGGESTED)
            .map((request) => (
              <p key={request} className="sf-muted">
                Change requested: {request}
              </p>
            ))}
          {isSent && (
            <p>
              <b className="su-claude">Claude</b> Done. Save returns its error now, with a test.
            </p>
          )}
        </div>
      </section>
      {isSent && <p>That is the whole loop: ask, mark viewed, send, read the reply. Then merge.</p>}
    </Frame>
  )
}
