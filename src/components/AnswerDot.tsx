import type { AnswerMark } from '../review/answerMarks'

// Blue as in Mail: a filled dot is an answer you have not seen; a ring is a question still waiting for one.
export const AnswerDot = ({ mark }: { mark: AnswerMark | undefined }) =>
  mark ? (
    <span className={`answer-dot answer-${mark}`} role="img" aria-label={mark === 'new' ? 'New answer to your question' : 'Your question waits for an answer'} title={mark === 'new' ? 'New answer to your question' : 'Your question waits for an answer'} />
  ) : null
