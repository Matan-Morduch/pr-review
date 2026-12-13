import { useEffect, useRef, useState } from 'react'
import { ActionButton } from './ActionButton'

export interface PrAction {
  id: string
  label: string
  hint?: string
  disabled?: boolean
  danger?: boolean
  confirm?: string
  run: () => unknown
}

export function PrActions({ actions, busy }: { actions: PrAction[]; busy: string | null }) {
  const [open, setOpen] = useState(false)
  const [confirming, setConfirming] = useState<string | null>(null)
  const holder = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const close = () => {
      setOpen(false)
      setConfirming(null)
    }
    const onPointer = (event: PointerEvent) => {
      if (!holder.current?.contains(event.target as Node)) close()
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.stopPropagation()
      close()
    }
    document.addEventListener('pointerdown', onPointer)
    document.addEventListener('keydown', onKey, true)
    return () => {
      document.removeEventListener('pointerdown', onPointer)
      document.removeEventListener('keydown', onKey, true)
    }
  }, [open])

  const choose = (action: PrAction) => {
    if (action.confirm && confirming !== action.id) {
      setConfirming(action.id)
      return
    }
    setOpen(false)
    setConfirming(null)
    return action.run()
  }

  return (
    <div className="pr-actions" ref={holder}>
      <button className="btn btn-primary" aria-haspopup="menu" aria-expanded={open} disabled={busy !== null} onClick={() => setOpen((was) => !was)}>
        {busy ?? 'PR actions'} <span aria-hidden="true">▾</span>
      </button>
      {open && (
        <div className="pr-actions-menu" role="menu">
          {actions.map((action) => (
            <ActionButton
              key={action.id}
              role="menuitem"
              className={action.danger ? 'pr-action pr-action-danger' : 'pr-action'}
              disabled={action.disabled}
              title={action.hint}
              onClick={() => choose(action)}
            >
              <span>{confirming === action.id ? action.confirm : action.label}</span>
              {action.hint && <span className="pr-action-hint">{action.hint}</span>}
            </ActionButton>
          ))}
        </div>
      )}
    </div>
  )
}
