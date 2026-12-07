import { BeakerIcon, BugIcon, CheckIcon, CommentDiscussionIcon, FlameIcon, GitPullRequestIcon, LightBulbIcon, MoonIcon, SunIcon, TasklistIcon } from '@primer/octicons-react'
import { useEffect, useSyncExternalStore } from 'react'
import { openPage, pageVisit, subscribeToPages } from '../lib/pageHistory'
import { keyHint, keyPressed, useSettings } from '../lib/settings'
import { inPageChange, setUrlParams, useSearch } from '../lib/urlParam'
import { type DeskGroup, type DeskItem, type DeskKind, deskKeyOf, nextYourTurn, stepDesk } from './desk'
import { deskItems, markDesk, useDesk } from './useDesk'

const ICON: Record<DeskKind, typeof BugIcon> = {
  pr: GitPullRequestIcon,
  bug: BugIcon,
  devtest: BeakerIcon,
  improvement: LightBulbIcon,
  orchestrator: CommentDiscussionIcon,
  investigation: FlameIcon,
  work: TasklistIcon,
}

const GROUP_TITLE: Record<DeskGroup, string> = {
  you: 'Your turn',
  working: 'Claude working',
  parked: 'Parked',
}

const HOUR_MS = 60 * 60 * 1000

const tomorrowMorning = (now: Date): string => new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 9).toISOString()

export const goToDesk = (item: DeskItem) => {
  const change = inPageChange(window.location.search, item.href)
  if (change) setUrlParams(change)
  else openPage(item.href)
}

const useCurrentKey = (): string | null => {
  useSyncExternalStore(subscribeToPages, pageVisit)
  return deskKeyOf(useSearch())
}

const done = (item: DeskItem) => markDesk({ key: item.key, action: 'done', sig: item.sig })
const snooze = (item: DeskItem, until: string) => markDesk({ key: item.key, action: 'snooze', until })

const COUNT_PREFIX = /^\(\d+\) /

const showCount = (count: number) => {
  const base = document.title.replace(COUNT_PREFIX, '')
  const next = count > 0 ? `(${count}) ${base}` : base
  if (next !== document.title) document.title = next
}

export const DeskWatch = () => {
  useSettings()
  const { items } = useDesk()
  const key = useCurrentKey()
  const here = items?.find((item) => item.key === key) ?? null
  const yourTurn = (items ?? []).filter((item) => item.group === 'you').length
  const sig = here?.sig
  const fresh = here?.fresh === true
  useEffect(() => {
    if (key)
      void markDesk({
        key,
        action: 'open',
        sig: deskItems().find((item) => item.key === key)?.sig,
      })
  }, [key])
  useEffect(() => {
    if (key && fresh) void markDesk({ key, action: 'open', sig })
  }, [key, fresh, sig])
  useEffect(() => {
    showCount(yourTurn)
    const title = document.querySelector('title')
    if (!title) return
    const watcher = new MutationObserver(() => showCount(yourTurn))
    watcher.observe(title, { childList: true })
    return () => watcher.disconnect()
  }, [yourTurn])
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const list = deskItems()
      const at = deskKeyOf(window.location.search)
      const current = list.find((item) => item.key === at) ?? null
      const go = (item: DeskItem | null) => {
        event.preventDefault()
        if (item) goToDesk(item)
      }
      if (keyPressed('deskNext', event, 'always')) return go(nextYourTurn(list, at))
      if (keyPressed('deskDown', event, 'never')) return go(stepDesk(list, at, 1))
      if (keyPressed('deskUp', event, 'never')) return go(stepDesk(list, at, -1))
      if (!current) return
      if (keyPressed('deskDone', event, 'never')) {
        event.preventDefault()
        const next = nextYourTurn(list, at)
        void done(current)
        if (next && next.key !== current.key) goToDesk(next)
        return
      }
      if (keyPressed('deskSnooze', event, 'never')) {
        event.preventDefault()
        void snooze(current, new Date(Date.now() + HOUR_MS).toISOString())
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  return null
}

const DeskRow = ({ item, current }: { item: DeskItem; current: boolean }) => {
  const Icon = ICON[item.kind]
  const snoozed = item.group === 'parked' && item.note.startsWith('snoozed')
  return (
    <div className={`desk-row desk-${item.group}${current ? ' desk-current' : ''}${item.fresh ? ' desk-fresh' : ''}`}>
      <a
        className="desk-main"
        href={item.href}
        aria-current={current ? 'page' : undefined}
        onClick={(event) => {
          if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return
          event.preventDefault()
          goToDesk(item)
        }}
      >
        <span className="desk-state" aria-hidden="true">
          {item.group === 'working' ? <span className="mini-spinner" /> : item.fresh ? <span className="desk-dot" /> : null}
        </span>
        <Icon size={14} className={`desk-icon desk-icon-${item.kind}`} aria-label={item.kind} />
        <span className="desk-text">
          <span className="desk-title">{item.title}</span>
          <span className="desk-meta">
            <span className="hub-code">{item.code}</span>
            {item.project && item.project !== item.code && <span>{item.project}</span>}
            {item.note && <span className="desk-note">{item.note}</span>}
          </span>
        </span>
      </a>
      <span className="desk-tools">
        {snoozed ? (
          <button className="desk-tool" title="Wake it now" aria-label="Wake it now" onClick={() => void markDesk({ key: item.key, action: 'unsnooze' })}>
            <SunIcon size={12} />
          </button>
        ) : (
          <>
            <button
              className="desk-tool"
              title={`Snooze an hour${keyHint('deskSnooze')}. Shift-click: till tomorrow 9:00`}
              aria-label="Snooze"
              onClick={(event) => void snooze(item, event.shiftKey ? tomorrowMorning(new Date()) : new Date(Date.now() + HOUR_MS).toISOString())}
            >
              <MoonIcon size={12} />
            </button>
          </>
        )}
        <button className="desk-tool" title={`Done: off the desk until something about it changes${keyHint('deskDone')}`} aria-label="Done" onClick={() => void done(item)}>
          <CheckIcon size={12} />
        </button>
      </span>
    </div>
  )
}

export const DeskList = () => {
  const { items, error } = useDesk()
  const key = useCurrentKey()
  if (!items) return <div className="muted drawer-empty">{error ? `Could not load the desk: ${error}` : 'Loading the desk…'}</div>
  const groups = (['you', 'working', 'parked'] as const).map((group) => ({
    group,
    rows: items.filter((item) => item.group === group),
  }))
  return (
    <div className="desk" aria-label="Desk">
      {error && <div className="muted drawer-empty">Could not refresh: {error}</div>}
      {items.length === 0 && <div className="muted drawer-empty">Nothing needs you right now.</div>}
      {groups
        .filter(({ rows }) => rows.length > 0)
        .map(({ group, rows }) => (
          <section key={group} className="desk-group">
            <h3 className="desk-group-title">
              {GROUP_TITLE[group]} <span className="muted">{rows.length}</span>
              {group === 'you' && <span className="desk-hint muted">{keyHint('deskNext').replace(/[()]/g, '').trim()} next</span>}
            </h3>
            {rows.map((item) => (
              <DeskRow key={item.key} item={item} current={item.key === key} />
            ))}
          </section>
        ))}
      <div className="muted drawer-legend">
        {keyHint('deskDown', 'deskUp').replace(/[()]/g, '').trim()} move · {keyHint('deskDone').replace(/[()]/g, '').trim()} done · {keyHint('deskSnooze').replace(/[()]/g, '').trim()} snooze an hour.
        An item you opened stays here until you mark it done.
      </div>
    </div>
  )
}
