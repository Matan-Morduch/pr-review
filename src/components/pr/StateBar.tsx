import { type ReactNode, useEffect, useId, useLayoutEffect, useRef } from 'react'
import type { PrActionId, PrState, PrStateAction, StateShape } from '../../factory/prState'
import { type StripNotice, stripOf } from '../../factory/prStrip'
import { Btn, Mark, Menu, type Tone } from '../../factory/ui/kit'
import './pr.css'
import './phone.css'
import './tabs.css'
import { Caret } from '../../factory/ui/Caret'

const TONE: Record<StateShape, Tone> = { 'needs-you': 'you', moving: 'moving', stopped: 'stopped', done: 'done', waiting: 'waiting' }

export interface NoticeAction {
  label: string
  hint?: string
  look?: 'primary' | 'ghost'
  // What it starts shows on the page, so the list closes once it did.
  leaves?: true
  run: () => unknown
}

export interface Notice extends StripNotice {
  actions?: NoticeAction[]
  // What you can work through: the findings, the files. Shown under the row in the list.
  body?: ReactNode
}

interface Props {
  // Null while the review still loads.
  state: PrState | null
  notices: readonly Notice[]
  progress: { text: string; share: number } | null
  onAction: (id: PrActionId) => unknown
  open: boolean
  onOpen: (open: boolean) => void
  disabled?: boolean
}

const SplitButton = ({ action, menu, onAction, disabled }: { action: PrStateAction; menu: PrStateAction[]; onAction: Props['onAction']; disabled?: boolean }) => (
  <span className="pr-split">
    <Btn look="primary" onClick={() => onAction(action.id)} disabled={disabled} title={action.hint}>
      {action.label}
    </Btn>
    <Menu label="Other ways to approve" trigger={<Caret />}>
      {[action, ...menu].map((choice, at) => (
        <button key={choice.id} type="button" onClick={() => void onAction(choice.id)}>
          <span aria-hidden="true">{at === 0 ? '✓ ' : '   '}</span>
          {choice.label}
          {choice.hint && <span className="sf-muted"> · {choice.hint}</span>}
        </button>
      ))}
    </Menu>
  </span>
)

// On a phone the bar covers the bottom of the screen, so the page must know how tall its words make it (see phone.css).
const useOwnHeight = () => {
  const box = useRef<HTMLElement>(null)
  useLayoutEffect(() => {
    const bar = box.current
    if (!bar) return
    const watch = new ResizeObserver(() => document.documentElement.style.setProperty('--pr-state-height', `${bar.offsetHeight}px`))
    watch.observe(bar)
    return () => watch.disconnect()
  }, [])
  return box
}

// These show something else on the page, so the list gets out of the way. After any other button it stays and shows what came of the click.
const GOES_ELSEWHERE: ReadonlySet<PrActionId> = new Set(['open-log', 'tell-claude', 'show-conflict', 'reorder', 'answer', 'read-replies', 'open-requests', 'review-changes', 'watch', 'pick-session', 'order', 'next-step', 'open-parent', 'open-next', 'open-project'])

const NoticeButtons = ({ notice, leads = false, onLeave }: { notice: Notice; leads?: boolean; onLeave: () => void }) => (
  <>
    {(notice.actions ?? []).map((action) => (
      <Btn key={action.label} look={leads ? action.look : action.look === 'primary' ? undefined : action.look} onClick={() => (action.leaves ? Promise.resolve(action.run()).then(onLeave) : action.run())} title={action.hint}>
        {action.label}
      </Btn>
    ))}
  </>
)

const Line = ({ tone, label, sub, children, below }: { tone: Tone; label: string; sub?: string; children?: ReactNode; below?: ReactNode }) => (
  <li>
    <div className="pr-more-line">
      <Mark tone={tone} />
      <div className="pr-more-words">
        <b>{label}</b> {sub && <span className="sf-muted">{sub}</span>}
      </div>
      <div className="sf-right">{children}</div>
    </div>
    {below}
  </li>
)

/** The one strip of a PR: the most important message with its button. Everything else that is true waits behind "2 more". */
export const StateBar = ({ state, notices, progress, onAction, open, onOpen, disabled }: Props) => {
  const box = useOwnHeight()
  const listId = useId()
  const { lead, notices: otherNotices, states } = stripOf(state, notices)
  const count = otherNotices.length + states.length
  const isOpen = open && count > 0
  const list = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!isOpen) return
    // It lies over the page, so a click on anything else puts it away.
    const onPointer = ({ target }: PointerEvent) => {
      if (!(target instanceof Element) || box.current?.contains(target) || list.current?.contains(target) || target.closest('.dialog-backdrop, .menu-backdrop')) return
      onOpen(false)
    }
    const onKey = (event: KeyboardEvent) => {
      // A half-written answer in the list closes on its own Esc first.
      if (event.key !== 'Escape' || event.defaultPrevented || (event.target instanceof HTMLElement && event.target.matches('input, textarea'))) return
      if (document.querySelector('.menu-backdrop, .dialog-backdrop')) return
      event.preventDefault()
      onOpen(false)
    }
    window.addEventListener('keydown', onKey)
    window.addEventListener('pointerdown', onPointer)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('pointerdown', onPointer)
    }
  }, [box, isOpen, onOpen])
  const act = (id: PrActionId) => {
    if (GOES_ELSEWHERE.has(id)) onOpen(false)
    return onAction(id)
  }
  const words = lead?.state ?? lead?.notice
  const toggle = count > 0 && (
    <Btn look="ghost" className="pr-more-toggle" aria-expanded={isOpen} aria-controls={isOpen ? listId : undefined} onClick={() => onOpen(!isOpen)} title={isOpen ? 'Hide the rest' : [...states, ...otherNotices].map(({ label }) => label).join(' · ')}>
      {count} more <Caret open={isOpen} />
    </Btn>
  )
  return (
    <>
      <section ref={box} className="sf pr-state" aria-label="State of this PR" data-state={lead?.state?.id ?? lead?.notice?.id} data-primary={lead?.state?.primary?.id}>
        {words ? (
          <>
            <Mark tone={TONE[words.shape]} />
            <div className="pr-state-words">
              <b>{words.label}</b>{' '}
              <span className="pr-state-sub" title={words.sub}>
                {words.sub}
              </span>
            </div>
          </>
        ) : (
          <span className="sf-muted">Loading the review…</span>
        )}
        <div className="sf-right">
          {progress && (
            <span className="pr-read" role="img" aria-label={`Review progress: ${progress.text}`} title={progress.text}>
              <span className="pr-progress">
                <span style={{ width: `${Math.round(progress.share * 100)}%` }} />
              </span>
              {Math.floor(progress.share * 100)}% read
            </span>
          )}
          {toggle}
          {lead?.notice && <NoticeButtons notice={lead.notice} leads onLeave={() => onOpen(false)} />}
          {lead?.state?.side.map((action) => (
            <Btn key={action.id} look={action.id === 'reorder' ? 'ghost' : 'plain'} onClick={() => onAction(action.id)} title={action.hint} disabled={disabled}>
              {action.label}
            </Btn>
          ))}
          {lead?.state?.primary &&
            (lead.state.primary.menu ? (
              <SplitButton action={lead.state.primary} menu={lead.state.primary.menu} onAction={onAction} disabled={disabled} />
            ) : (
              <Btn key={lead.state.primary.id} look="primary" onClick={() => onAction(lead.state!.primary!.id)} title={lead.state.primary.hint} disabled={disabled}>
                {lead.state.primary.label}
              </Btn>
            ))}
        </div>
      </section>
      {isOpen && (
        <div ref={list} id={listId} className="sf pr-more-list" role="region" aria-label="Everything else about this PR">
          <ul>
            {states.map((row) => (
              <Line key={row.id} tone={TONE[row.shape]} label={row.label} sub={row.sub}>
                {row.actions.map((action) => (
                  <Btn key={action.id} look={action.id === 'reorder' ? 'ghost' : 'plain'} onClick={() => act(action.id)} title={action.hint} disabled={disabled}>
                    {action.label}
                  </Btn>
                ))}
              </Line>
            ))}
            {otherNotices.map((notice) => (
              <Line key={notice.id} tone={TONE[notice.shape]} label={notice.label} sub={notice.sub} below={notice.body}>
                <NoticeButtons notice={notice} onLeave={() => onOpen(false)} />
              </Line>
            ))}
          </ul>
          {progress && <p className="sf-muted">{progress.text}</p>}
        </div>
      )}
    </>
  )
}
