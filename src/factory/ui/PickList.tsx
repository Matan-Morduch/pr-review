import { type ReactNode, useEffect, useId, useMemo, useRef, useState } from 'react'
import { matchingChoices, type PickChoice } from './choices'
import { NamedTicket } from './ProjectPath'
import './pickList.css'
import { Caret } from './Caret'

// One button that opens a searchable list. Meant for dozens of choices, where a chip or a menu line for each does not work.
export const PickList = ({ label, trigger, choices, value, onPick, placeholder = 'Name or id', align = 'right' }: { label: string; trigger: ReactNode; choices: PickChoice[]; value?: string; onPick: (value: string) => unknown; placeholder?: string; align?: 'left' | 'right' }) => {
  const [open, setOpen] = useState(false)
  const [typed, setTyped] = useState('')
  const [at, setAt] = useState(0)
  const box = useRef<HTMLDivElement>(null)
  const button = useRef<HTMLButtonElement>(null)
  const list = useId()
  const found = useMemo(() => (open ? matchingChoices(choices, typed) : []), [open, choices, typed])
  const current = Math.min(at, Math.max(0, found.length - 1))
  const show = () => {
    setTyped('')
    setAt(Math.max(0, choices.findIndex((choice) => choice.value === value)))
    setOpen(true)
  }
  const close = () => {
    setOpen(false)
    button.current?.focus()
  }
  const pick = (choice: PickChoice | undefined) => {
    if (!choice) return
    close()
    void onPick(choice.value)
  }
  useEffect(() => {
    if (!open) return
    const away = (event: MouseEvent) => !box.current?.contains(event.target as Node) && setOpen(false)
    document.addEventListener('mousedown', away)
    return () => document.removeEventListener('mousedown', away)
  }, [open])
  useEffect(() => {
    if (open) document.getElementById(`${list}-${current}`)?.scrollIntoView({ block: 'nearest' })
  }, [open, current, list])
  return (
    <div ref={box} className="sf-menu">
      <button ref={button} type="button" className="sf-btn sf-pick" aria-label={label} aria-haspopup="listbox" aria-expanded={open} onClick={() => (open ? setOpen(false) : show())}>
        {trigger}
        <Caret />
      </button>
      {open && (
        <div className={`sf-pick-list ${align}`}>
          <input
            autoFocus
            role="combobox"
            aria-label={`${label}: search`}
            aria-expanded="true"
            aria-controls={list}
            aria-activedescendant={found[current] ? `${list}-${current}` : undefined}
            placeholder={placeholder}
            value={typed}
            onChange={(event) => {
              setTyped(event.target.value)
              setAt(0)
            }}
            onKeyDown={(event) => {
              const last = found.length - 1
              if (event.key === 'ArrowDown') setAt(Math.min(last, current + 1))
              else if (event.key === 'ArrowUp') setAt(Math.max(0, current - 1))
              else if (event.key === 'PageDown') setAt(Math.min(last, current + 8))
              else if (event.key === 'PageUp') setAt(Math.max(0, current - 8))
              else if (event.key === 'Enter') pick(found[current])
              else if (event.key === 'Escape') close()
              else if (event.key === 'Tab') return setOpen(false)
              else return
              event.preventDefault()
              event.stopPropagation()
            }}
          />
          <ul id={list} role="listbox" aria-label={label}>
            {found.map((choice, position) => (
              <li key={choice.value} id={`${list}-${position}`} role="option" aria-selected={choice.value === value} className={position === current ? 'at' : undefined} onMouseMove={() => setAt(position)} onClick={() => pick(choice)}>
                <NamedTicket id={choice.id} name={choice.name} />
                {choice.detail && <span className="sf-muted">{choice.detail}</span>}
              </li>
            ))}
            {found.length === 0 && <li className="sf-muted none">Nothing matches "{typed}".</li>}
          </ul>
        </div>
      )}
    </div>
  )
}
