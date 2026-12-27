import { type ButtonHTMLAttributes, type CSSProperties, type KeyboardEvent, type ReactNode, useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'
import { ActionButton } from '../../components/ActionButton'
import { useLockScroll } from '../../lib/useLockScroll'
import { useToastPlace } from '../../lib/useToastPlace'
import './kit.css'

export type Tone = 'you' | 'moving' | 'stopped' | 'done' | 'waiting'

const SHAPE: Record<Tone, [string, string]> = {
  you: ['●', 'needs you'],
  moving: ['◐', 'moving'],
  stopped: ['■', 'stopped'],
  done: ['◆', 'done'],
  waiting: ['○', 'waiting'],
}

export const Mark = ({ tone, words = SHAPE[tone][1] }: { tone: Tone; words?: string }) => (
  <span className={`sf-mark ${tone}`} role="img" aria-label={words} title={words}>
    {SHAPE[tone][0]}
  </span>
)

type Look = 'primary' | 'ghost' | 'danger' | 'plain'
const look = (kind: Look = 'plain', extra = '') => `sf-btn ${kind === 'plain' ? '' : kind} ${extra}`.trim().replace(/\s+/g, ' ')

type BtnProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'onClick'> & { look?: Look; busyText?: ReactNode; onClick: () => unknown }
// Returns the promise of the work, so the button shows that it is busy and ignores a second click.
export const Btn = ({ look: kind, className, onClick, ...rest }: BtnProps) => <ActionButton {...rest} className={look(kind, className)} onClick={() => told(onClick)} />

const sayFailure = (failure: unknown) => showToast(failure instanceof Error ? failure.message : String(failure))
// A request that fails is said in a toast, so no click ends in silence.
export const told = (work: () => unknown): unknown => {
  try {
    const result = work()
    return result instanceof Promise ? result.catch(sayFailure) : result
  } catch (failure) {
    return sayFailure(failure)
  }
}

export const LinkBtn = ({ href, look: kind, children, external = false }: { href: string; look?: Look; children: ReactNode; external?: boolean }) => (
  <a className={look(kind)} href={href} {...(external ? { target: '_blank', rel: 'noreferrer' } : {})}>
    {children}
  </a>
)

export const Pill = ({ tone, children }: { tone?: Tone; children: ReactNode }) => <span className={`sf-pill ${tone ?? ''}`.trim()}>{children}</span>
export const Tag = ({ children }: { children: string }) => <span className={`sf-tag ${children === 'logic' ? 'logic' : ''}`.trim()}>{children}</span>
export const Label = ({ children }: { children: ReactNode }) => <h2 className="sf-label">{children}</h2>
// With `lines` a row is one title line and one detail line, two each on a phone; the whole text is the tooltip.
export const Group = ({ children, label, lines }: { children: ReactNode; label?: string; lines?: boolean }) => (
  <ul className={lines ? 'sf-group sf-lines' : 'sf-group'} aria-label={label}>
    {children}
  </ul>
)

export const Title = ({ title, sub, children }: { title: ReactNode; sub?: ReactNode; children?: ReactNode }) => (
  <header className="sf-title">
    <h1>{title}</h1>
    {sub && <span className="sf-muted">{sub}</span>}
    {children && <div className="sf-right">{children}</div>}
  </header>
)

export interface RowProps {
  tone?: Tone
  lead?: ReactNode
  title: ReactNode
  // The tooltip, when the title is a shorter form of it.
  full?: string
  href?: string
  pill?: ReactNode
  detail?: ReactNode
  // The whole text when `detail` is only its start: the row gets a More button.
  more?: string
  why?: ReactNode
  actions?: ReactNode
  selected?: boolean
  id?: string
  className?: string
  style?: CSSProperties
}

const textOf = (node: ReactNode) => (typeof node === 'string' ? node : undefined)

export const Row = ({ tone, lead, title, full = textOf(title), href, pill, detail, more, why, actions, selected, id, className, style }: RowProps) => {
  const [open, setOpen] = useState(false)
  const hasMore = more !== undefined && (more.trim() !== textOf(detail)?.trim() || full !== textOf(title))
  return (
    <li className={['sf-row', className, selected ? 'selected' : '', open ? 'sf-open' : ''].filter(Boolean).join(' ')} style={style} data-row={id}>
      {lead ?? (tone ? <Mark tone={tone} /> : <span className="sf-no-lead" />)}
      <div>
        <div className="sf-row-head">
          {href ? (
            <a className="sf-row-title" href={href} title={full}>
              {title}
            </a>
          ) : (
            <span className="sf-row-title" title={full}>
              {open ? full : title}
            </span>
          )}
          {pill && <> {pill}</>}
        </div>
        {detail && (
          <div className="sf-row-detail" title={textOf(detail)}>
            {open ? more : detail}
          </div>
        )}
        {why && <div className="sf-row-why">{why}</div>}
      </div>
      <div className="sf-row-actions">
        {hasMore && (
          <button type="button" className="sf-btn ghost" aria-expanded={open} aria-label={`${open ? 'Less' : 'More'}: ${full ?? ''}`} onClick={() => setOpen(!open)}>
            {open ? 'Less' : 'More'}
          </button>
        )}
        {actions}
      </div>
    </li>
  )
}

export interface Choice<Value extends string> {
  value: Value
  label: string
  disabled?: boolean
}

// Too many choices for the width stay on one line that scrolls sideways, with the chosen one in sight.
export const Segmented = <Value extends string>({ choices, value, onChange, label }: { choices: Choice<Value>[]; value: Value; onChange: (value: Value) => void; label: string }) => {
  const line = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const chosen = line.current?.querySelector<HTMLElement>('[aria-pressed="true"]')
    if (line.current && chosen) line.current.scrollLeft = chosen.offsetLeft - (line.current.clientWidth - chosen.offsetWidth) / 2
    // A choice that comes in later moves the chosen one, so it is brought into sight again.
  }, [value, choices.length])
  return (
    <div className="sf-seg" role="group" aria-label={label}>
      <div ref={line} className="sf-seg-line">
        {choices.map((choice) => (
          <button key={choice.value} type="button" aria-pressed={choice.value === value} disabled={choice.disabled} onClick={() => onChange(choice.value)}>
            {choice.label}
          </button>
        ))}
      </div>
    </div>
  )
}

// With `line` the chips stay on one line on a phone and scroll sideways, with the first one that is on in sight.
export const Chips = <Value extends string>({ choices, on, onToggle, label, line }: { choices: Choice<Value>[]; on: ReadonlySet<Value>; onToggle: (value: Value) => void; label: string; line?: boolean }) => {
  const box = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const chosen = box.current?.querySelector<HTMLElement>('[aria-pressed="true"]')
    if (line && box.current && chosen) box.current.scrollLeft = chosen.offsetLeft - (box.current.clientWidth - chosen.offsetWidth) / 2
  }, [line])
  return (
    <div ref={box} className={line ? 'sf-chips sf-chips-line' : 'sf-chips'} role="group" aria-label={label}>
      {choices.map((choice) => (
        <button key={choice.value} type="button" className="sf-chip" aria-pressed={on.has(choice.value)} disabled={choice.disabled} onClick={() => onToggle(choice.value)}>
          {choice.label}
        </button>
      ))}
    </div>
  )
}

export const Switch = ({ on, label, onChange, disabled }: { on: boolean; label: string; onChange: (on: boolean) => unknown; disabled?: boolean }) => (
  <button type="button" role="switch" aria-checked={on} aria-label={label} className="sf-switch" disabled={disabled} onClick={() => void onChange(!on)} />
)

export const Strip = ({ title, children, action }: { title: string; children: ReactNode; action?: ReactNode }) => (
  <div className="sf-strip">
    <span>
      <b>{title}</b> {children}
    </span>
    <div className="sf-right">{action}</div>
  </div>
)

export const NextLine = ({ tone, text, sub, action }: { tone: Tone; text: string; sub?: ReactNode; action?: ReactNode }) => (
  <div className="sf-next">
    <Mark tone={tone} />
    <div>
      <b>{text}</b>
      {sub && <div className="sf-row-detail">{sub}</div>}
    </div>
    <div className="sf-right">{action}</div>
  </div>
)

export const Empty = ({ title, children }: { title: string; children: ReactNode }) => (
  <div className="sf-empty">
    <b>{title}</b>
    {children}
  </div>
)

// What a page or a sheet shows until its first answer.
export const Loading = ({ children = 'Loading…' }: { children?: ReactNode }) => (
  <p className="sf-loading" role="status">
    <span className="sf-spin" aria-hidden="true" />
    <span>{children}</span>
  </p>
)

// On a page: what could not be read. `title` says what it means for you, `error` is what the server said.
export const Trouble = ({ title, error, children }: { title?: string; error: ReactNode; children?: ReactNode }) =>
  error ? (
    <div className="sf-card sf-trouble" role="alert">
      <Mark tone="stopped" />
      <div>
        {title && <b>{title}</b>} {children} <span className={title ? 'sf-muted' : undefined}>{error}</span>
      </div>
    </div>
  ) : null

// In a sheet or a form: why the button did not do it.
export const Problem = ({ children }: { children: ReactNode }) =>
  children ? (
    <p className="sf-problem" role="alert">
      <span aria-hidden="true">■</span>
      <span>{children}</span>
    </p>
  ) : null

export const Stats = ({ items }: { items: { label: string; value: string }[] }) => (
  <div className="sf-stats">
    {items.map((item) => (
      <div key={item.label} className="sf-stat">
        <span className="sf-muted">{item.label}</span>
        <b>{item.value}</b>
      </div>
    ))}
  </div>
)

const FOCUSABLE = 'a[href], button:not(:disabled), input:not(:disabled), textarea:not(:disabled), select:not(:disabled), [tabindex]:not([tabindex="-1"])'

const keepFocusInside = (event: KeyboardEvent<HTMLDivElement>) => {
  if (event.key !== 'Tab') return
  const all = [...event.currentTarget.querySelectorAll<HTMLElement>(FOCUSABLE)]
  const [first, last] = [all[0], all[all.length - 1]]
  if (!first || !last) return
  // The sheet itself has the focus when it opens without a field.
  if (event.shiftKey && (document.activeElement === first || document.activeElement === event.currentTarget)) {
    event.preventDefault()
    last.focus()
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault()
    first.focus()
  }
}

// `focusField` false keeps the focus on the sheet itself, so a field is not focused unless it says autoFocus.
export const Sheet = ({ title, children, actions, onClose, wide, className, focusField = true }: { title: string; children: ReactNode; actions?: ReactNode; onClose: () => void; wide?: boolean; className?: string; focusField?: boolean }) => {
  const id = useId()
  const box = useRef<HTMLDivElement>(null)
  const body = useRef<HTMLDivElement>(null)
  const [scrolls, setScrolls] = useState(false)
  useLockScroll(true)
  // A line above the buttons says that there is more below them.
  useLayoutEffect(() => {
    const inside = body.current
    if (!inside) return
    const look = () => setScrolls(inside.scrollTop + inside.clientHeight < inside.scrollHeight - 4)
    const watch = new ResizeObserver(look)
    for (const part of [inside, ...inside.children]) watch.observe(part)
    inside.addEventListener('scroll', look, { passive: true })
    look()
    return () => {
      watch.disconnect()
      inside.removeEventListener('scroll', look)
    }
  }, [])
  useEffect(() => {
    const before = document.activeElement
    const inside = box.current
    if (inside && !inside.contains(document.activeElement)) (inside.querySelector<HTMLElement>(focusField ? '[autofocus], input, textarea' : '[autofocus]') ?? inside).focus()
    return () => {
      if (before instanceof HTMLElement) before.focus()
    }
  }, [])
  // A button that goes away after its click leaves the focus on the page itself, outside the sheet.
  useEffect(() => {
    const onKey = (event: globalThis.KeyboardEvent) => event.key === 'Escape' && document.activeElement === document.body && onClose()
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose])
  return createPortal(
    <div
      className="sf sf-overlay"
      onMouseDown={(event) => event.target === event.currentTarget && onClose()}
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return
        event.stopPropagation()
        onClose()
      }}
    >
      <div ref={box} className={['sf-sheet', wide && 'sf-wide', className].filter(Boolean).join(' ')} role="dialog" aria-modal="true" aria-labelledby={id} tabIndex={-1} onKeyDown={keepFocusInside}>
        <h2 id={id}>{title}</h2>
        <div ref={body} className="sf-sheet-body">
          {children}
        </div>
        <div className={scrolls ? 'sf-sheet-actions more' : 'sf-sheet-actions'}>{actions ?? <Btn onClick={onClose}>Done</Btn>}</div>
      </div>
    </div>,
    document.body,
  )
}

export const Menu = ({ label = 'More', trigger = '⋯', children }: { label?: string; trigger?: ReactNode; children: ReactNode }) => {
  const [open, setOpen] = useState(false)
  const [shift, setShift] = useState(0)
  const box = useRef<HTMLDivElement>(null)
  const list = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const close = (event: MouseEvent) => !box.current?.contains(event.target as Node) && setOpen(false)
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [open])
  // Opens to the left of its button, but stays 8 px inside the screen, as on a phone where the button sits on the left.
  useLayoutEffect(() => {
    if (!open) return setShift(0)
    const edge = list.current?.getBoundingClientRect().left
    if (edge !== undefined && edge < 8) setShift(8 - edge)
  }, [open])
  return (
    <div ref={box} className="sf-menu" onKeyDown={(event) => event.key === 'Escape' && open && (event.stopPropagation(), setOpen(false))}>
      <button type="button" className="sf-btn" aria-label={label} aria-expanded={open} onClick={() => setOpen(!open)}>
        {trigger}
      </button>
      {open && (
        <div ref={list} className="sf-menu-list" style={{ translate: `${shift}px` }} onClick={() => setOpen(false)}>
          {children}
        </div>
      )}
    </div>
  )
}

interface ToastState {
  id: number
  text: string
  action?: { label: string; run: () => unknown }
}
let toast: ToastState | null = null
let toastTimer = 0
const toastListeners = new Set<() => void>()
const setToast = (next: ToastState | null) => {
  toast = next
  toastListeners.forEach((listener) => listener())
}
const TOAST_MS = 8000
export const showToast = (text: string, action?: ToastState['action']) => {
  window.clearTimeout(toastTimer)
  setToast({ id: Date.now(), text, action })
  toastTimer = window.setTimeout(() => setToast(null), TOAST_MS)
}
export const Toasts = () => {
  const current = useSyncExternalStore(
    (listener) => {
      toastListeners.add(listener)
      return () => toastListeners.delete(listener)
    },
    () => toast,
  )
  const box = useToastPlace(current)
  return (
    <div role="status" aria-live="polite" className="sf">
      {current && (
        <div className="sf-toast" key={current.id} ref={box}>
          {current.text}
          {current.action && (
            <Btn
              look="ghost"
              onClick={async () => {
                await current.action?.run()
                setToast(null)
              }}
            >
              {current.action.label}
            </Btn>
          )}
        </div>
      )}
    </div>
  )
}
