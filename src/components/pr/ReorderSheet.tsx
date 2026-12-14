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

const QUICK_REASONS = ['The order felt wrong', 'Steps were too big', 'Steps were too small', 'New commits landed']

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
    { id: 'everything', label: 'Everything', detail: 'A new order of what you have not read yet.', show: true },
    { id: 'fresh', label: 'Everything, in a fresh session', detail: 'For when the session is stuck or too full. It does not remember the conversation.', show: true },
    { id: 'keep-first', label: 'Keep the first order', detail: `Puts back the steps from before the app had them repaired.${overshot ? ' That repair changed more steps than it was asked to.' : ''} Your viewed lines and requests stay.`, show: firstOrder },
  ]
  const asksWhy = choice === 'everything' || choice === 'fresh'
  const confirm = async () => {
    closeDraft(draft)
    onClose()
    await onReorder(choice, reason.trim())
  }
  return (
    <Sheet
      title="Reorder"
      onClose={onClose}
      actions={
        <>
          <Btn onClick={onClose}>Cancel</Btn>
          <Btn look="primary" onClick={confirm}>
            {choice === 'keep-first' ? 'Keep it' : 'Reorder'}
          </Btn>
        </>
      }
    >
      <div className="pr-choices" role="radiogroup" aria-label="What to order">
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
            placeholder="Why? Claude gets this, so the new order can fix it. You can leave it empty."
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
