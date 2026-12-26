import { useState } from 'react'
import { Btn, Sheet } from '../../factory/ui/kit'
import { closeDraft, draftId, draftText, writeDraft } from '../../lib/drafts'
import { keyPressed } from '../../lib/settings'

export type ReorderChoice = 'new-lines' | 'everything' | 'fresh' | 'keep-first'

interface Props {
  hasOrder: boolean
  firstOrder: boolean
  overshot: boolean
  start: ReorderChoice
  onReorder: (choice: ReorderChoice, reason: string) => unknown
  onClose: () => void
}

const QUICK_REASONS = ['The steps came in the wrong order', 'Steps were too big', 'Steps were too small', 'New commits came in']

export const ReorderSheet = ({ hasOrder, firstOrder, overshot, start, onReorder, onClose }: Props) => {
  const draft = draftId('reorder')
  const [choice, setChoice] = useState<ReorderChoice>(start)
  const [reason, setReason] = useState(() => draftText(draft) ?? '')
  const change = (next: string) => {
    setReason(next)
    writeDraft(draft, next)
  }
  const choices: { id: ReorderChoice; label: string; detail: string; show: boolean }[] = [
    { id: 'new-lines', label: 'New lines only', detail: 'Keeps the steps and your requests. Claude places what changed since.', show: hasOrder },
    { id: 'everything', label: 'Everything', detail: 'New steps for what you have not read yet.', show: true },
    { id: 'fresh', label: 'Everything, in a new conversation', detail: 'For when Claude is stuck or its memory is full. It does not remember this conversation.', show: true },
    { id: 'keep-first', label: 'Keep the first steps', detail: `Puts back the steps from before the app had them repaired.${overshot ? ' That repair changed more steps than it was asked to.' : ''} Your viewed lines and requests stay.`, show: firstOrder },
  ]
  const asksWhy = choice === 'everything' || choice === 'fresh'
  const confirm = async () => {
    closeDraft(draft)
    onClose()
    await onReorder(choice, reason.trim())
  }
  return (
    <Sheet
      title="Prepare the review again"
      onClose={onClose}
      actions={
        <>
          <Btn onClick={onClose}>Cancel</Btn>
          <Btn look="primary" onClick={confirm}>
            {choice === 'keep-first' ? 'Keep them' : 'Prepare again'}
          </Btn>
        </>
      }
    >
      <div className="sf-choices" role="radiogroup" aria-label="What to prepare">
        {choices
          .filter((entry) => entry.show)
          .map((entry) => (
            <label key={entry.id}>
              <input type="radio" name="reorder" checked={choice === entry.id} onChange={() => setChoice(entry.id)} />
              <span>
                <b>{entry.label}</b>
                <span className="sf-row-detail">{entry.detail}</span>
              </span>
            </label>
          ))}
      </div>
      {asksWhy && (
        <>
          <div className="sf-chips">
            {QUICK_REASONS.map((quick) => (
              <button key={quick} type="button" className="sf-chip" onClick={() => change(reason ? `${reason}; ${quick}` : quick)}>
                {quick}
              </button>
            ))}
          </div>
          <textarea
            rows={2}
            value={reason}
            aria-label="Why"
            placeholder="Why? Claude gets this, so the new steps can be better. You can leave it empty."
            onChange={(event) => change(event.target.value)}
            onKeyDown={(event) => {
              if (keyPressed('send', event.nativeEvent, 'always')) void confirm()
            }}
          />
        </>
      )}
    </Sheet>
  )
}
