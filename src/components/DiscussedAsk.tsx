import { ActionButton } from './ActionButton'
import { ClaudeText } from './Markdown'
import { type AskView, conversationAnswer, NO_CHANGE_ANSWER } from '../review/discussedAsk'
import './discussedAsk.css'

interface Props {
  view: AskView
  onAnswer: (text: string) => unknown
  onWrite: () => void
}

// A question you talked through still waits for an answer that goes with Send review; this says so and offers it in one click.
export const DiscussedAsk = ({ view, onAnswer, onWrite }: Props) => (
  <div className="discussed-ask" role="group" aria-label="Discussed, not answered">
    <strong>
      You discussed this ({view.discussed} message{view.discussed === 1 ? '' : 's'}) — not answered yet
    </strong>
    <div className="muted">The conversation alone sends nothing: Claude acts on an answer, which goes with Send review.</div>
    {view.latest && (
      <div className="discussed-ask-latest">
        <div className="chat-who">Claude’s latest question</div>
        <ClaudeText text={view.latest} />
      </div>
    )}
    <div className="discussed-ask-actions">
      {!view.latest && (
        <ActionButton className="btn btn-primary" onClick={() => onAnswer(conversationAnswer(view))} title="Queues an answer for Send review that tells Claude to act on where this conversation ended">
          Answer with this conversation
        </ActionButton>
      )}
      <button className={view.latest ? 'btn btn-primary' : 'btn'} onClick={onWrite}>
        Answer…
      </button>
      <ActionButton className="btn" onClick={() => onAnswer(NO_CHANGE_ANSWER)} title={`Queues “${NO_CHANGE_ANSWER}” for Send review`}>
        No change needed
      </ActionButton>
    </div>
  </div>
)
