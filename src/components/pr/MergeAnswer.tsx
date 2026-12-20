import { useState } from 'react'
import { draftId, draftText, writeDraft, closeDraft } from '../../lib/drafts'
import { keyPressed } from '../../lib/settings'
import { Btn } from '../../factory/ui/kit'
import { answerHint, type HookDecision, type MergeDecision, type QuestionDecision, toolingHint } from '../../hub/mergeDecisions'

interface Props {
  note: string
  decision: MergeDecision | null
  onRetry: (hint: string) => Promise<unknown>
  onCommitPastHook: (tree: string) => Promise<unknown>
  onClose: () => void
}

const useNote = () => {
  const draft = draftId('merge', 'answer')
  const [text, setText] = useState(() => draftText(draft) ?? '')
  const change = (value: string) => {
    setText(value)
    writeDraft(draft, value)
  }
  return { text, change, done: () => closeDraft(draft) }
}

const NoteBox = ({ value, onChange, onSend, label, placeholder }: { value: string; onChange: (value: string) => void; onSend: () => void; label: string; placeholder: string }) => (
  <textarea
    rows={2}
    value={value}
    onChange={(event) => onChange(event.target.value)}
    onKeyDown={(event) => {
      if (keyPressed('send', event.nativeEvent, 'always') && value.trim()) onSend()
    }}
    placeholder={placeholder}
    aria-label={label}
  />
)

const Question = ({ decision, onRetry }: { decision: QuestionDecision; onRetry: Props['onRetry'] }) => {
  const note = useNote()
  const send = async (optionId: string | null) => {
    await onRetry(answerHint(decision, optionId, note.text))
    note.done()
  }
  return (
    <section className="sf sf-card pr-merge-answer" aria-label="Claude asks how to merge">
      <b>Claude needs your choice</b>
      <p className="pr-merge-lead">{decision.summary}</p>
      {decision.conflicts.length > 0 && (
        <ul className="pr-merge-conflicts">
          {decision.conflicts.map((conflict) => (
            <li key={conflict.file}>
              <code>{conflict.file}</code>
              {conflict.base && <span><b>{decision.baseRef}:</b> {conflict.base}</span>}
              {conflict.pr && <span><b>This PR:</b> {conflict.pr}</span>}
            </li>
          ))}
        </ul>
      )}
      <div className="pr-merge-options" role="group" aria-label="Choices">
        {decision.options.map((option) => (
          <Btn key={option.id} look={option.id === decision.recommended ? 'primary' : undefined} className="pr-merge-option" onClick={() => send(option.id)} busyText="Starting…">
            <span className="pr-merge-option-head">
              {option.id} · {option.label}
              {option.id === decision.recommended && <em> Claude recommends</em>}
            </span>
            {option.detail && <span className="pr-merge-option-detail">{option.detail}</span>}
          </Btn>
        ))}
      </div>
      {decision.recommended && decision.why && <p>Why Claude recommends {decision.recommended}: {decision.why}</p>}
      <NoteBox value={note.text} onChange={note.change} onSend={() => void send(null)} label="Your note for Claude" placeholder="Optional: add to your choice, or answer in your own words." />
      <div className="sf-sheet-actions">
        <Btn onClick={() => send(null)} disabled={!note.text.trim()} busyText="Starting…">
          Answer with only my note
        </Btn>
      </div>
    </section>
  )
}

const Hook = ({ decision, onRetry, onCommitPastHook }: { decision: HookDecision; onRetry: Props['onRetry']; onCommitPastHook: Props['onCommitPastHook'] }) => {
  const note = useNote()
  const retry = async (hint: string) => {
    await onRetry(hint)
    note.done()
  }
  const offer = decision.offer
  const canCommit = offer?.commit === true
  const refused = offer && !offer.commit ? offer.why : 'It is still checking the merge on the machine.'
  const files = decision.paths.slice(0, 6)
  return (
    <section className="sf sf-card pr-merge-answer" aria-label="The commit hook stopped the merge">
      <b>The merge itself is fine. The repository’s commit hook is what fails.</b>
      <p>{decision.summary}</p>
      <dl className="pr-merge-facts">
        <dt>What fails</dt>
        <dd>{decision.hook}</dd>
        <dt>On</dt>
        <dd>
          {files.map((file) => (
            <code key={file}>{file}</code>
          ))}
          {decision.paths.length > files.length && <span> and {decision.paths.length - files.length} more</span>}
        </dd>
        {decision.failure && (
          <>
            <dt>It said</dt>
            <dd>
              <pre>{decision.failure}</pre>
            </dd>
          </>
        )}
        {decision.tried && (
          <>
            <dt>Claude tried</dt>
            <dd>{decision.tried}</dd>
          </>
        )}
      </dl>
      {canCommit ? (
        <p>
          The app checked the merge Claude prepared on the machine: these files come unchanged from {decision.baseRef}, this PR does not touch them, and the merged code differs from {decision.baseRef} only in this PR’s own files. Committing past the hook makes exactly that merge commit without running the repository’s commit hooks, pushes it, and writes what was skipped and why into this PR’s history.
        </p>
      ) : (
        <p>The app will not commit past the hook here. {refused}</p>
      )}
      <NoteBox value={note.text} onChange={note.change} onSend={() => void retry(toolingHint(decision, note.text))} label="Your note for Claude" placeholder="Optional: anything Claude should know about the tooling." />
      <div className="sf-sheet-actions">
        <Btn onClick={() => retry(toolingHint(decision, note.text))} busyText="Starting…" title="Claude looks for the cause again and fixes it the normal way, never by skipping the hook">
          Ask Claude to fix the tooling
        </Btn>
        <Btn onClick={() => retry(note.text)} busyText="Starting…" title="For when the hook was fixed on the base branch meanwhile">
          Try the merge again
        </Btn>
        {canCommit && (
          <Btn look="primary" onClick={() => onCommitPastHook(decision.tree)} busyText="Committing…">
            Commit the merge past the hook
          </Btn>
        )}
      </div>
    </section>
  )
}

const FreeText = ({ note: said, onRetry, onClose }: Pick<Props, 'note' | 'onRetry' | 'onClose'>) => {
  const note = useNote()
  const retry = async () => {
    await onRetry(note.text)
    note.done()
    onClose()
  }
  return (
    <section className="sf sf-card pr-merge-answer" aria-label="Tell Claude how to merge">
      <b>Claude</b>
      <p>{said}</p>
      <NoteBox value={note.text} onChange={note.change} onSend={() => void retry()} label="Your note for Claude" placeholder="Tell Claude how to go on, in your own words." />
      <div className="sf-sheet-actions">
        <Btn onClick={onClose}>Cancel</Btn>
        <Btn look="primary" onClick={retry} busyText="Starting…">
          {note.text.trim() ? 'Try again with this' : 'Try again'}
        </Btn>
      </div>
    </section>
  )
}

export const MergeAnswer = ({ note, decision, onRetry, onCommitPastHook, onClose }: Props) =>
  decision?.kind === 'question' ? (
    <Question decision={decision} onRetry={onRetry} />
  ) : decision?.kind === 'hook' ? (
    <Hook decision={decision} onRetry={onRetry} onCommitPastHook={onCommitPastHook} />
  ) : (
    <FreeText note={note} onRetry={onRetry} onClose={onClose} />
  )
