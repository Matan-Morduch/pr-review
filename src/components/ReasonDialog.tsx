import { useState } from 'react'
import { keyLabel, keyPressed, keysOf } from '../lib/settings'
import { ActionButton } from './ActionButton'

interface Props {
  onConfirm: (reason: string) => unknown
  onCancel: () => void
}

const QUICK_REASONS = [
  'The order felt wrong',
  'Steps were too big',
  'Steps were too small',
  'Trying a setting',
  'New commits landed',
]

export const ReasonDialog = ({ onConfirm, onCancel }: Props) => {
  const [reason, setReason] = useState('')
  const confirm = () => {
    if (reason.trim()) return onConfirm(reason.trim())
  }
  return (
    <div className="dialog-backdrop" onClick={onCancel}>
      <div className="dialog" role="dialog" aria-label="Why reorder" onClick={(event) => event.stopPropagation()}>
        <header className="dialog-head">
          <strong>Why are you reordering?</strong>
        </header>
        <div className="dialog-body">
          <div className="muted">
            Saved with this run in the ordering history, and passed to Claude so the new order can fix it.
          </div>
          <div className="quick-reasons">
            {QUICK_REASONS.map((quick) => (
              <button className="chip chip-link" key={quick} onClick={() => setReason((current) => (current ? `${current}; ${quick}` : quick))}>
                {quick}
              </button>
            ))}
          </div>
          <textarea
            autoFocus
            value={reason}
            placeholder="What was wrong with the current order, or what are you trying?"
            onChange={(event) => setReason(event.target.value)}
            onKeyDown={(event) => {
              if (keyPressed('send', event.nativeEvent, 'always')) confirm()
              if (event.key === 'Escape') onCancel()
            }}
          />
          <div className="composer-actions">
            <span className="muted">{keysOf('send') ? `${keyLabel('send')} to start` : ''}</span>
            <button className="btn" onClick={onCancel}>
              Cancel
            </button>
            <ActionButton className="btn btn-primary" onClick={confirm} disabled={!reason.trim()}>
              Reorder
            </ActionButton>
          </div>
        </div>
      </div>
    </div>
  )
}
