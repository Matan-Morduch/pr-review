import { type FocusEvent, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { showInbox, useInbox } from '../../hub/useDesk'
import type { InboxView } from '../inboxTypes'
import { showToast } from '../ui/kit'
import { call } from './api'
import { badgeHref, badgeLines, type BadgeLine } from './badge'

const GAP = 4
const EDGE = 8
const LEAVE_MS = 150

const dismiss = async ({ key, signature }: NonNullable<BadgeLine['dismiss']>) => {
  const mark = (action: 'clear' | 'unclear') => call<InboxView>('/inbox/mark', { key, signature, action }).then(showInbox)
  try {
    await mark('clear')
    showToast('Dismissed until something about it changes.', { label: 'Undo', run: () => mark('unclear') })
  } catch (failure) {
    showToast(failure instanceof Error ? failure.message : String(failure))
  }
}

// The count says how many; pointing at it says which, and each one opens from there.
export const CountBadge = ({ ticket, count }: { ticket: string; count: number }) => {
  const inbox = useInbox()
  const lines = useMemo(() => badgeLines(inbox?.blocked ?? [], ticket), [inbox, ticket])
  const [open, setOpen] = useState(false)
  const [place, setPlace] = useState<{ left: number; top: number } | null>(null)
  const badge = useRef<HTMLAnchorElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const leaving = useRef<number | undefined>(undefined)

  const show = () => {
    window.clearTimeout(leaving.current)
    setOpen(true)
  }
  const hideSoon = () => {
    window.clearTimeout(leaving.current)
    leaving.current = window.setTimeout(() => setOpen(false), LEAVE_MS)
  }
  const onBlur = (event: FocusEvent) => {
    const next = event.relatedTarget as Node | null
    if (!next || !(badge.current?.contains(next) || list.current?.contains(next))) setOpen(false)
  }
  useEffect(() => () => window.clearTimeout(leaving.current), [])

  useLayoutEffect(() => {
    if (!open) return setPlace(null)
    const at = badge.current?.getBoundingClientRect()
    const box = list.current?.getBoundingClientRect()
    if (!at || !box) return
    const below = at.bottom + GAP
    setPlace({ left: Math.max(EDGE, Math.min(at.left, window.innerWidth - box.width - EDGE)), top: below + box.height > window.innerHeight - EDGE ? Math.max(EDGE, at.top - GAP - box.height) : below })
  }, [open, lines.length])

  useEffect(() => {
    if (!open) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      setOpen(false)
      badge.current?.focus()
    }
    const close = () => setOpen(false)
    document.addEventListener('keydown', onKey)
    document.addEventListener('scroll', close, true)
    return () => {
      document.removeEventListener('keydown', onKey)
      document.removeEventListener('scroll', close, true)
    }
  }, [open])

  const said = `${count} need${count === 1 ? 's' : ''} you`
  return (
    <>
      <a
        ref={badge}
        className="sf-count"
        href={badgeHref(lines, ticket)}
        aria-label={count === 1 && lines[0] ? `${said}: ${lines[0].title}` : `${said}: show them on Work`}
        aria-expanded={open}
        onMouseEnter={show}
        onMouseLeave={hideSoon}
        onFocus={show}
        onBlur={onBlur}
      >
        {count}
      </a>
      {open && lines.length > 0 && (
        <div
          ref={list}
          role="group"
          aria-label={said}
          className="sf-menu-list sf-count-list"
          style={place ? { left: place.left, top: place.top } : { visibility: 'hidden' }}
          onMouseEnter={show}
          onMouseLeave={hideSoon}
          onBlur={onBlur}
        >
          {lines.map((line) => (
            <div key={line.key} className="sf-count-line">
              <span className="sf-count-title">{line.title}</span>
              <span className="sf-count-actions">
                <a href={line.open.href} onClick={() => setOpen(false)}>
                  {line.open.label}
                </a>
                {line.dismiss && (
                  <button type="button" onClick={() => line.dismiss && void dismiss(line.dismiss)}>
                    Dismiss
                  </button>
                )}
              </span>
            </div>
          ))}
        </div>
      )}
    </>
  )
}
