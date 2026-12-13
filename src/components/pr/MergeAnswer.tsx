import { useState } from 'react'
import { draftId, draftText, writeDraft, closeDraft } from '../../lib/drafts'
import { keyPressed } from '../../lib/settings'
import { Btn } from '../../factory/ui/kit'

export const MergeAnswer = ({ note, onRetry, onClose }: { note: string; onRetry: (hint: string) => Promise<unknown>; onClose: () => void }) => {
  const draft = draftId('merge', 'answer')
  const [hint, setHint] = useState(() => draftText(draft) ?? '')
  const retry = async () => {
    await onRetry(hint)
    closeDraft(draft)
    onClose()
  }
  return (
    <section className="sf sf-card pr-merge-answer" aria-label="Tell Claude how to merge">
      <b>Claude</b>
      <p>{note}</p>
      <textarea
        autoFocus
        rows={2}
        value={hint}
        onChange={(event) => {
          setHint(event.target.value)
          writeDraft(draft, event.target.value)
        }}
        onKeyDown={(event) => {
          if (keyPressed('send', event.nativeEvent, 'always') && hint.trim()) void retry()
        }}
        placeholder="For example: keep master’s fallback and add a test for the missing method."
        aria-label="Your note for Claude"
      />
      <div className="sf-sheet-actions">
        <Btn onClick={onClose}>Cancel</Btn>
        <Btn look="primary" onClick={retry} disabled={!hint.trim()} busyText="Starting…">
          Try again with this
        </Btn>
      </div>
    </section>
  )
}
