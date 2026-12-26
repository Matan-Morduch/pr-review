import { type ReactNode, useState } from 'react'
import { Btn } from '../ui/kit'

const KEY = 'pr-review.settings-more'

const readOpen = (): string[] => {
  try {
    const found: unknown = JSON.parse(window.localStorage.getItem(KEY) ?? '[]')
    return Array.isArray(found) ? found.filter((one): one is string => typeof one === 'string') : []
  } catch {
    return []
  }
}

// Settings that few people need, behind one button. What you opened stays open after a reload.
export const More = ({ id, label, forced = false, children }: { id: string; label: string; forced?: boolean; children: ReactNode }) => {
  const [open, setOpen] = useState(() => readOpen().includes(id))
  const shown = open || forced
  const toggle = () => {
    setOpen(!open)
    window.localStorage.setItem(KEY, JSON.stringify(open ? readOpen().filter((one) => one !== id) : [...readOpen(), id]))
  }
  return (
    <>
      {!forced && (
        <div>
          <Btn aria-expanded={shown} onClick={toggle}>
            {shown ? `Hide ${label}` : `Show ${label}`}
          </Btn>
        </div>
      )}
      {shown && children}
    </>
  )
}
