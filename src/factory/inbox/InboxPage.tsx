import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react'
import { setUrlParams, useUrlParam } from '../../lib/urlParam'
import { timeAgo } from '../../lib/time'
import { openPage } from '../../lib/pageHistory'
import { createGate, runGated } from '../../lib/actionGate'
import { keyPressed } from '../../lib/settings'
import { refreshDesk, showInbox, useDesk } from '../../hub/useDesk'
import { snoozeChoices, snoozeNote } from '../../hub/snooze'
import type { EventRow } from '../events'
import { type InboxAction, type InboxRequest, type InboxRow, type InboxView, type SnoozedRow, withText } from '../inboxTypes'
import { call, useResource } from '../shell/api'
import { itemLink, placeLink } from '../shell/routes'
import { Btn, Empty, Group, Label, LinkBtn, Loading, Menu, Problem, Row, Sheet, showToast, Strip, Title, Trouble } from '../ui/kit'
import { PickList } from '../ui/PickList'
import { NamedTicket, ProjectPath } from '../ui/ProjectPath'
import { placeText, titleInPlace } from '../projectOf'
import { usePlaces } from '../usePlaces'
import { restOfDetail } from '../inboxDesk'
import { undoEvent } from '../AskNextTime'
import { policyOfEvent } from '../events'
import { Notices } from './NoticesList'
import { SnoozeSheet } from './SnoozeSheet'
import { choiceOf, countText, FILTER_PARAM, headerText, NO_PROJECT, projectChoices } from './projectFilter'
import { awayNews, awayText, readVisit, visitNow } from './away'
import { stayAt } from './selection'
import { saidAfter } from './rowSaid'
import { undoOf } from '../alwaysDo'
import { stillReading } from './stillReading'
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
  const places = usePlaces()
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
        <Sheet title="While you were away" wide onClose={() => setAll(false)} actions={<><LinkBtn href={placeLink('activity', { view: 'log' })}>Open the log</LinkBtn><Btn onClick={() => setAll(false)}>Done</Btn></>}>
          <Group>
            {news.map((event) => (
              <Row
                key={event.id}
                tone={/failed|stopped/.test(event.type) ? 'stopped' : 'done'}
                title={event.text}
                detail={[event.ticket && placeText(places.of(event.ticket)), event.where, timeAgo(event.at)].filter(Boolean).join(' · ')}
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
      <Problem>{error}</Problem>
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
  const asked = useUrlParam(FILTER_PARAM)
  const places = usePlaces()
  const reading = stillReading(view?.loading ?? [])
  const [at, setAt] = useState<string | null>(null)
  const [why, setWhy] = useState<ReadonlySet<string>>(new Set())
  const [answering, setAnswering] = useState<string | null>(null)
  const [later, setLater] = useState(false)
  const [allFresh, setAllFresh] = useState(false)
  const [picking, setPicking] = useState<InboxRow | null>(null)

  const [gate] = useState(() => createGate())

  const choices = useMemo(() => projectChoices(view?.blocked ?? [], view?.fresh ?? []), [view])
  // In the address, so it survives a reload and the way back from a row, and the Inbox link on the left starts without it.
  const picked = asked === null || asked === '' ? null : asked === NO_PROJECT ? NO_PROJECT : asked.toUpperCase()
  const pickedName = picked === null || picked === NO_PROJECT ? { id: '', name: 'No project' } : (choices.find((choice) => choice.value === picked) ?? { id: picked, name: places.nameOf(picked) })
  const pickProject = (value: string | null) => {
    setUrlParams({ [FILTER_PARAM]: value })
    setAllFresh(false)
    setAt(null)
  }
  const all = { blocked: view?.blocked.length ?? 0, fresh: view?.fresh.length ?? 0 }
  const inProject = (row: InboxRow) => picked === null || choiceOf(row) === picked
  const blocked = (view?.blocked ?? []).filter(inProject)
  const fresh = (view?.fresh ?? []).filter(inProject)
  const shownFresh = allFresh ? fresh : fresh.slice(0, SHOW_FRESH)
  const hidden = fresh.length - shownFresh.length
  const snoozed = (view?.later.snoozed ?? []).filter(inProject)
  const muted = (view?.later.muted ?? []).filter(inProject)
  const quiet = (view?.later.waiting ?? []).filter(inProject)
  const walk = [...blocked, ...shownFresh]
  const walkKeys = walk.map((row) => row.key).join('\n')
  const walked = useRef<string[]>([])
  useEffect(() => {
    const before = walked.current
    const keys = walkKeys ? walkKeys.split('\n') : []
    walked.current = keys
    setAt((current) => stayAt(before, keys, current))
  }, [walkKeys])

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

  const send = (request: InboxRequest) => call<unknown>(request.path.replace(/^\/api/, ''), request.body ?? {}, request.method)
  const act = async (row: InboxRow, action: InboxAction) => {
    if (action.kind === 'answer' && action.request) return setAnswering(answering === row.key ? null : row.key)
    if (action.kind !== 'request' || !action.request) return action.href && openPage(action.href)
    try {
      const answer = await send(action.request)
      const undo = undoOf(answer)
      showToast(saidAfter(action.label, answer), undo ? { label: 'Undo', run: () => send(undo).then((said) => showToast(saidAfter('Undo', said))).then(reload) } : undefined)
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

  // The time and the effort stand in two short lines, beside the two lines of the text, so the text keeps its room.
  const when = (row: InboxRow) => (
    <>
      {row.since && <span>{timeAgo(row.since)}</span>}
      {row.since && row.effort && <span className="sf-inbox-dot"> · </span>}
      {row.effort && <span>{row.effort}</span>}
    </>
  )
  const line = (row: InboxRow, position: number) => (
    <Row
      key={row.key}
      id={row.key}
      selected={row.key === at}
      tone={row.tone}
      title={
        <span className="sf-inbox-title">
          <span title={row.title}>{titleInPlace(row.title, row.place)}</span>
          {row.pr && row.name && (
            <span className="sf-inbox-name" title={row.name}>
              {row.name}
            </span>
          )}
        </span>
      }
      detail={
        <span className={why.has(row.key) || answering === row.key ? 'sf-inbox-detail whole' : 'sf-inbox-detail'}>
          <span className="sf-inbox-where">
            <ProjectPath place={row.place} subTold={row.place.sub !== null && row.place.sub.name !== '' && row.title.includes(row.place.sub.name)} />
          </span>
          <span className="sf-inbox-said" title={restOfDetail(row)}>
            {restOfDetail(row)}
          </span>
        </span>
      }
      why={
        (why.has(row.key) || answering === row.key) && (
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
        )
      }
      actions={
        <>
          <span className="sf-inbox-extra">{row.secondary.map((action) => button(row, action, false))}</span>
          <span className={row.since || row.effort ? 'sf-inbox-when' : 'sf-inbox-when none'}>
            {row.bucket === 'new' && (
              <span className="sf-on-hover">
                <Btn onClick={() => snooze(row, snoozeChoices(new Date())[0].until, '1 hour')}>Snooze</Btn>
                <Btn onClick={() => clear(row)}>Clear</Btn>
              </span>
            )}
            {when(row)}
          </span>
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

  const laterText = [snoozed.length > 0 && `${snoozed.length} snoozed`, muted.length > 0 && `${muted.length} muted`, quiet.length > 0 && `${quiet.length} waiting for an answer`].filter(Boolean).join(' · ')
  const moreText = [hidden > 0 && `${hidden} more`, laterText && `Later: ${laterText}`].filter(Boolean).join(' · ')
  const laterDetail = (row: InboxRow, how: string) => [row.pr && row.name, placeText(row.place), how].filter(Boolean).join(' · ')
  const untilText = (row: SnoozedRow) => (row.untilWhat === 'time' && row.until ? snoozeNote(row.until, new Date()) : row.untilWhat === 'replies' ? 'until new replies' : 'until something changes')

  return (
    <div className="sf-page sf-inbox">
      <Title title="Inbox" sub={view && headerText({ blocked: blocked.length, fresh: fresh.length }, all, picked !== null) + (reading ? ' so far' : '')}>
        {picked !== null && (
          <Btn look="ghost" onClick={() => pickProject(null)}>
            Show all projects
          </Btn>
        )}
        {(choices.length > 1 || picked !== null) && (
          <PickList
            label="Show one project"
            trigger={picked === null ? <span>All projects</span> : <NamedTicket {...pickedName} />}
            value={picked ?? ''}
            choices={[{ value: '', id: '', name: 'All projects', detail: countText(all) }, ...choices.map((choice) => ({ ...choice, detail: countText(choice) }))]}
            onPick={(value) => pickProject(value || null)}
          />
        )}
      </Title>
      <Trouble title="The server does not answer." error={error}>
        {view ? 'This is the last list it sent.' : 'So this is not an empty Inbox.'}
      </Trouble>
      {reading && (
        <Loading>{reading}</Loading>
      )}
      <Notices />
      <Away />
      {!view && !error && <Loading />}
      {view && (
        <>
          {blocked.length > 0 && (
            <>
              <Label>Blocked on you · most blocking first</Label>
              <Group label="Blocked on you">{blocked.map(line)}</Group>
            </>
          )}
          {blocked.length === 0 && picked !== null && (
            <Empty title={`Nothing in ${pickedName.name || pickedName.id} is blocked on you`}>{all.blocked > 0 ? `${all.blocked} in other projects ${all.blocked === 1 ? 'is' : 'are'}.` : 'Nothing in the other projects either.'}</Empty>
          )}
          {blocked.length === 0 && picked === null && !reading && <Empty title="Nothing waits for you">Questions from Claude, stopped merges and replies to read show up here.</Empty>}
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
                      <span className="sf-inbox-extra">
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
                      </span>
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
          <div className="sf-inbox-later">
            <Group>
              {snoozed.map((row) => (
                <Row key={row.key} tone="waiting" title={row.title} detail={laterDetail(row, untilText(row))} actions={<Btn onClick={() => mark(row, 'unsnooze')}>Bring back</Btn>} />
              ))}
              {muted.map((row) => (
                <Row key={row.key} tone="waiting" title={row.title} detail={laterDetail(row, 'muted')} actions={<Btn onClick={() => mark(row, 'unmute')}>Unmute</Btn>} />
              ))}
              {quiet.map((row) => (
                <Row key={row.key} tone="waiting" title={row.title} detail={laterDetail(row, 'you wait for an answer there')} actions={<LinkBtn href={row.primary.href ?? itemLink(row.item)}>Open</LinkBtn>} />
              ))}
            </Group>
          </div>
        </Sheet>
      )}
    </div>
  )
}
