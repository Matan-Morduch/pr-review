import { type ReactNode, useEffect, useMemo, useState } from 'react'
import { timeAgo } from '../../lib/time'
import { openPage } from '../../lib/pageHistory'
import { createGate, runGated } from '../../lib/actionGate'
import { keyPressed } from '../../lib/settings'
import { refreshDesk, showInbox, useDesk } from '../../hub/useDesk'
import { snoozeChoices, snoozeNote } from '../../hub/snooze'
import type { EventRow } from '../events'
import { type InboxAction, type InboxRow, type InboxView, type SnoozedRow, withText } from '../inboxTypes'
import { call, useResource } from '../shell/api'
import { placeLink } from '../shell/routes'
import { Btn, Chips, Empty, Group, Label, LinkBtn, Menu, Pill, Row, Sheet, showToast, Strip, Title } from '../ui/kit'
import { undoEvent } from '../AskNextTime'
import { policyOfEvent } from '../events'
import { Notices } from './NoticesList'
import { SnoozeSheet } from './SnoozeSheet'
import { awayNews, awayText, readVisit, visitNow } from './away'
import './inbox.css'

type MarkAction = 'clear' | 'unclear' | 'snooze' | 'unsnooze' | 'mute' | 'unmute'
interface MarkExtra {
  untilWhat?: 'time' | 'change' | 'replies'
  until?: string
}

const VISIT_KEY = 'pr-review.inbox-visit'
const DRAFTS_KEY = 'pr-review.inbox-answers'
const SHOW_FRESH = 4

const readDrafts = (): Record<string, string> => {
  try {
    return (JSON.parse(window.localStorage.getItem(DRAFTS_KEY) ?? '{}') as Record<string, string>) ?? {}
  } catch {
    return {}
  }
}
const saveDraft = (key: string, text: string) => {
  const { [key]: _old, ...rest } = readDrafts()
  window.localStorage.setItem(DRAFTS_KEY, JSON.stringify(text ? { ...rest, [key]: text } : rest))
}

const useAway = () => {
  const [since, setSince] = useState(() => {
    const visit = visitNow(readVisit(window.localStorage.getItem(VISIT_KEY)), Date.now())
    window.localStorage.setItem(VISIT_KEY, JSON.stringify(visit))
    return visit.awaySince
  })
  useEffect(() => {
    const seen = () => {
      if (document.visibilityState !== 'visible') return
      const visit = visitNow(readVisit(window.localStorage.getItem(VISIT_KEY)), Date.now())
      window.localStorage.setItem(VISIT_KEY, JSON.stringify(visit))
      setSince(visit.awaySince)
    }
    const timer = window.setInterval(seen, 60_000)
    document.addEventListener('visibilitychange', seen)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', seen)
    }
  }, [])
  const close = () => {
    window.localStorage.setItem(VISIT_KEY, JSON.stringify({ seenAt: new Date().toISOString(), awaySince: null }))
    setSince(null)
  }
  return { since, close }
}

const Away = () => {
  const { since, close } = useAway()
  const [all, setAll] = useState(false)
  const { data, reload } = useResource<{ events: EventRow[] }>(since ? `/events?by=app&since=${encodeURIComponent(since)}&limit=300` : null, 60_000)
  const events = data?.events ?? []
  const text = awayText(events)
  const news = awayNews(events)
  if (!since || !text) return null
  return (
    <>
      <Strip
        title="While you were away"
        action={
          <>
            <Btn look="ghost" onClick={() => setAll(true)}>
              See all {news.length}
            </Btn>
            <Btn look="ghost" onClick={close}>
              Got it
            </Btn>
          </>
        }
      >
        {text}
      </Strip>
      {all && (
        <Sheet title="While you were away" wide onClose={() => setAll(false)} actions={<LinkBtn href={placeLink('activity', { view: 'log' })}>Open the log</LinkBtn>}>
          <Group>
            {news.map((event) => (
              <Row
                key={event.id}
                tone={/failed|stopped/.test(event.type) ? 'stopped' : 'done'}
                title={event.text}
                detail={[event.ticket, event.where, timeAgo(event.at)].filter(Boolean).join(' · ')}
                actions={
                  event.undo && (
                    <Btn
                      look="ghost"
                      onClick={async () => {
                        await undoEvent(event.id, policyOfEvent(event))
                        await reload()
                      }}
                    >
                      Undo
                    </Btn>
                  )
                }
              />
            ))}
          </Group>
        </Sheet>
      )}
    </>
  )
}

const AnswerBox = ({ row, onSent }: { row: InboxRow; onSent: () => Promise<void> }) => {
  const [text, setText] = useState(() => readDrafts()[row.key] ?? '')
  const [error, setError] = useState<string | null>(null)
  const request = row.primary.request
  if (!request) return null
  const send = async () => {
    setError(null)
    try {
      const filled = withText(request, text.trim())
      await call(filled.path.replace(/^\/api/, ''), filled.body, filled.method)
      saveDraft(row.key, '')
      await onSent()
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure))
    }
  }
  return (
    <div className="sf-inbox-answer">
      <textarea
        autoFocus
        rows={3}
        aria-label="Your answer"
        value={text}
        onChange={(event) => {
          setText(event.target.value)
          saveDraft(row.key, event.target.value)
        }}
      />
      {error && <p role="alert">{error}</p>}
      <div className="sf-sheet-actions">
        {row.primary.href && (
          <LinkBtn look="ghost" href={row.primary.href}>
            Open it instead
          </LinkBtn>
        )}
        <Btn disabled={!text.trim()} onClick={send}>
          Send answer
        </Btn>
      </div>
    </div>
  )
}

export const InboxPage = () => {
  const { inbox: view, error } = useDesk()
  const reload = refreshDesk
  const [project, setProject] = useState<string | null>(null)
  const [at, setAt] = useState<string | null>(null)
  const [why, setWhy] = useState<ReadonlySet<string>>(new Set())
  const [answering, setAnswering] = useState<string | null>(null)
  const [later, setLater] = useState(false)
  const [allFresh, setAllFresh] = useState(false)
  const [picking, setPicking] = useState<InboxRow | null>(null)

  const [gate] = useState(() => createGate())

  const rows = [...(view?.blocked ?? []), ...(view?.fresh ?? [])]
  const projects = useMemo(() => [...new Set(rows.flatMap((row) => (row.project ? [row.project] : [])))].sort(), [view])
  const picked = project && projects.includes(project) ? project : null
  const inProject = (row: InboxRow) => picked === null || row.project === picked
  const blocked = (view?.blocked ?? []).filter(inProject)
  const fresh = (view?.fresh ?? []).filter(inProject)
  const shownFresh = allFresh ? fresh : fresh.slice(0, SHOW_FRESH)
  const hidden = fresh.length - shownFresh.length
  const snoozed = view?.later.snoozed ?? []
  const muted = view?.later.muted ?? []
  const walk = [...blocked, ...shownFresh]

  const mark = async (row: InboxRow, action: MarkAction, extra: MarkExtra = {}) => {
    const next = await call<InboxView>('/inbox/mark', { key: row.key, signature: row.signature, action, ...extra })
    showInbox(next)
    return next
  }
  const markWithUndo = async (row: InboxRow, action: 'clear' | 'snooze' | 'mute', extra: MarkExtra, said: string) => {
    try {
      await mark(row, action, extra)
      showToast(said, { label: 'Undo', run: () => mark(row, `un${action}`) })
    } catch (failure) {
      showToast(failure instanceof Error ? failure.message : String(failure))
    }
  }
  const clear = (row: InboxRow) => markWithUndo(row, 'clear', {}, 'Cleared until something about it changes.')
  const snooze = (row: InboxRow, until: string, label: string) => markWithUndo(row, 'snooze', { untilWhat: 'time', until }, `Snoozed: ${label}.`)

  const act = async (row: InboxRow, action: InboxAction) => {
    if (action.kind === 'answer' && action.request) return setAnswering(answering === row.key ? null : row.key)
    if (action.kind !== 'request' || !action.request) return action.href && openPage(action.href)
    try {
      await call(action.request.path.replace(/^\/api/, ''), action.request.body ?? {}, action.request.method)
      showToast(`${action.label}: done`)
      await reload()
    } catch (failure) {
      showToast(failure instanceof Error ? failure.message : String(failure))
    }
  }

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (document.querySelector('[role="dialog"]')) return
      const position = walk.findIndex((row) => row.key === at)
      const row = walk[position]
      const isWalk = keyPressed('inboxDown', event, 'never') || keyPressed('inboxUp', event, 'never')
      const step = keyPressed('inboxDown', event, 'never')
        ? () => setAt(walk[Math.min(walk.length - 1, position + 1)]?.key ?? null)
        : keyPressed('inboxUp', event, 'never')
          ? () => setAt(walk[Math.max(0, position - 1)]?.key ?? null)
          : row && keyPressed('deskDone', event, 'never')
            ? () => void clear(row)
            : row && keyPressed('deskSnooze', event, 'never')
              ? () => void snooze(row, snoozeChoices(new Date())[0].until, '1 hour')
              : row && event.key === 'Enter' && document.activeElement === document.body
                ? () => void runGated(gate, () => act(row, row.primary))
                : null
      if (!step) return
      event.preventDefault()
      if (row && !isWalk && event.repeat) return
      step()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })
  useEffect(() => {
    if (at) document.querySelector(`[data-row="${CSS.escape(at)}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [at])

  const button = (row: InboxRow, action: InboxAction, primary: boolean): ReactNode =>
    action.kind === 'open' && action.href ? (
      <LinkBtn key={action.label} href={action.href} look={primary ? 'primary' : 'plain'}>
        {action.label}
      </LinkBtn>
    ) : (
      <Btn key={action.label} look={primary ? 'primary' : 'plain'} onClick={() => act(row, action)}>
        {action.label}
      </Btn>
    )

  const line = (row: InboxRow, position: number) => (
    <Row
      key={row.key}
      id={row.key}
      selected={row.key === at}
      tone={row.tone}
      title={row.title}
      pill={row.project && <Pill>{row.project}</Pill>}
      detail={
        <>
          <span className={why.has(row.key) ? undefined : 'sf-clamp'}>{row.detail}</span>
          {[row.since && timeAgo(row.since), row.effort].filter(Boolean).join(' · ')}
        </>
      }
      why={
        <>
          {why.has(row.key) && row.why}
          {answering === row.key && (
            <AnswerBox
              row={row}
              onSent={async () => {
                setAnswering(null)
                showToast('Answer sent.')
                await reload()
              }}
            />
          )}
        </>
      }
      actions={
        <>
          {row.bucket === 'new' && (
            <span className="sf-on-hover">
              <Btn onClick={() => snooze(row, snoozeChoices(new Date())[0].until, '1 hour')}>Snooze</Btn>
              <Btn onClick={() => clear(row)}>Clear</Btn>
            </span>
          )}
          {row.secondary.map((action) => button(row, action, false))}
          {button(row, row.primary, position === 0)}
          <Menu label={`More for ${row.title}`}>
            <button type="button" onClick={() => setWhy(new Set(why.has(row.key) ? [...why].filter((key) => key !== row.key) : [...why, row.key]))}>
              Why is this here?
            </button>
            <hr />
            {snoozeChoices(new Date())
              .slice(0, 4)
              .map((choice) => (
                <button key={choice.label} type="button" onClick={() => void snooze(row, choice.until, choice.label)}>
                  Snooze: {choice.label}
                </button>
              ))}
            <button type="button" onClick={() => void markWithUndo(row, 'snooze', { untilWhat: 'change' }, 'Snoozed until something changes.')}>
              Snooze until something changes
            </button>
            <button type="button" onClick={() => setPicking(row)}>
              Snooze until…
            </button>
            {row.replies !== null && (
              <button type="button" onClick={() => void markWithUndo(row, 'snooze', { untilWhat: 'replies' }, 'Snoozed until new replies.')}>
                Snooze until new replies
              </button>
            )}
            <hr />
            <button type="button" onClick={() => void clear(row)}>
              Clear
            </button>
            {row.mutable && (
              <button type="button" onClick={() => void markWithUndo(row, 'mute', {}, 'Muted. Find it under Later.')}>
                Mute
              </button>
            )}
          </Menu>
        </>
      }
    />
  )

  const laterText = [snoozed.length > 0 && `${snoozed.length} snoozed`, muted.length > 0 && `${muted.length} muted`].filter(Boolean).join(' · ')
  const moreText = [hidden > 0 && `${hidden} more`, laterText && `Later: ${laterText}`].filter(Boolean).join(' · ')
  const untilText = (row: SnoozedRow) => (row.untilWhat === 'time' && row.until ? snoozeNote(row.until, new Date()) : row.untilWhat === 'replies' ? 'until new replies' : 'until something changes')

  return (
    <div className="sf-page">
      <Title title="Inbox" sub={view && `${blocked.length} blocked on you · ${fresh.length} new`}>
        {projects.length > 1 && (
          <Chips
            label="Show one project"
            choices={[{ value: '', label: 'All' }, ...projects.map((ticket) => ({ value: ticket, label: ticket }))]}
            on={new Set([picked ?? ''])}
            onToggle={(value) => setProject(value || null)}
          />
        )}
      </Title>
      {error && (
        <div className="sf-card" role="alert">
          <b>The server does not answer.</b> {view ? 'This is the last list it sent.' : 'So this is not an empty Inbox.'} <span className="sf-muted">{error}</span>
        </div>
      )}
      <Notices />
      <Away />
      {!view && !error && <p className="sf-muted">Loading…</p>}
      {view && (
        <>
          {blocked.length > 0 && (
            <>
              <Label>Blocked on you · most blocking first</Label>
              <Group label="Blocked on you">{blocked.map(line)}</Group>
            </>
          )}
          {blocked.length === 0 && <Empty title="Nothing waits for you">Questions from Claude, stopped merges and replies to read show up here. {view.loading.length > 0 && `Still reading ${view.loading.join(', ')}.`}</Empty>}
          {(fresh.length > 0 || moreText) && (
            <>
              <Label>New for you</Label>
              <Group label="New for you">
                {shownFresh.map((row) => line(row, blocked.length > 0 ? 1 : shownFresh.indexOf(row)))}
                {moreText && (
                  <Row
                    tone="waiting"
                    title={moreText}
                    actions={
                      <>
                        {hidden > 0 && (
                          <Btn look="ghost" onClick={() => setAllFresh(true)}>
                            Show
                          </Btn>
                        )}
                        {laterText && (
                          <Btn look="ghost" onClick={() => setLater(true)}>
                            Show later
                          </Btn>
                        )}
                      </>
                    }
                  />
                )}
              </Group>
            </>
          )}
        </>
      )}
      {picking && <SnoozeSheet title={picking.title} snooze={(until, label) => snooze(picking, until, label)} onClose={() => setPicking(null)} />}
      {later && (
        <Sheet title="Later" wide onClose={() => setLater(false)}>
          <Group>
            {snoozed.map((row) => (
              <Row key={row.key} tone="waiting" title={row.title} detail={untilText(row)} actions={<Btn onClick={() => mark(row, 'unsnooze')}>Bring back</Btn>} />
            ))}
            {muted.map((row) => (
              <Row key={row.key} tone="waiting" title={row.title} detail="muted" actions={<Btn onClick={() => mark(row, 'unmute')}>Unmute</Btn>} />
            ))}
          </Group>
        </Sheet>
      )}
    </div>
  )
}
