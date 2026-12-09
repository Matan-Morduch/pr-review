import { useWaits } from './useWaits'
import {
  BeakerIcon,
  BugIcon,
  CheckIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  CommentDiscussionIcon,
  FileDirectoryIcon,
  FlameIcon,
  GitPullRequestIcon,
  HourglassIcon,
  LightBulbIcon,
  MoonIcon,
  SunIcon,
  TasklistIcon,
} from '@primer/octicons-react'
import { useEffect, useSyncExternalStore } from 'react'
import { openPage, pageVisit, subscribeToPages } from '../lib/pageHistory'
import { keyHint, keyPressed, useSettings } from '../lib/settings'
import { inPageChange, setUrlParams, useSearch } from '../lib/urlParam'
import { type DeskGroup, type DeskItem, type DeskKind, deskAreas, deskKeyOf, nextYourTurn, stepDesk } from './desk'
import { deskItems, markDesk, setAwakeOnly, shownOnDesk, useAwakeOnly, useDesk } from './useDesk'
import { AreaTag } from './AreaTag'
import { type HubProject, projectLink } from './hub'
import { type ProjectDrag, sideOf } from './projectDrag'
import { useDrawer } from './useHub'

const ICON: Record<DeskKind, typeof BugIcon> = {
  pr: GitPullRequestIcon,
  bug: BugIcon,
  devtest: BeakerIcon,
  improvement: LightBulbIcon,
  orchestrator: CommentDiscussionIcon,
  investigation: FlameIcon,
  work: TasklistIcon,
  wait: HourglassIcon,
}

const CODE_OF_KIND: Record<DeskKind, string> = {
  pr: 'PR',
  bug: 'Dev test bug',
  devtest: 'Dev test',
  improvement: 'Improvement',
  orchestrator: 'Orchestrator',
  investigation: 'Investigation',
  work: 'Work',
  wait: 'Waiting',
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
      if (event.defaultPrevented) return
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
  const snoozed = item.snoozed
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
            <span className="hub-code">{item.code === item.project ? CODE_OF_KIND[item.kind] : item.code}</span>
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

const keyText = (...ids: Parameters<typeof keyHint>) =>
  keyHint(...ids)
    .replace(/[()]/g, '')
    .trim()

interface ProjectBlock {
  ticket: string
  title: string
  rows: DeskItem[]
}

const blocksOf = (items: DeskItem[], projects: HubProject[]): ProjectBlock[] => {
  const known = projects.map((project) => project.ticket)
  const blocks: ProjectBlock[] = projects.map((project) => ({
    ticket: project.ticket,
    title: project.title === project.ticket ? '' : project.title,
    rows: items.filter((item) => item.project === project.ticket),
  }))
  const others = items.filter((item) => !known.includes(item.project))
  return [...blocks, { ticket: '', title: 'Not in a project', rows: others }].filter((block) => block.rows.length > 0)
}

const Caret = ({ open, onToggle, label }: { open: boolean; onToggle: () => void; label: string }) => (
  <button
    className="drawer-caret"
    onClick={(event) => {
      event.preventDefault()
      onToggle()
    }}
    aria-expanded={open}
    aria-label={open ? `Collapse ${label}` : `Expand ${label}`}
  >
    {open ? <ChevronDownIcon size={12} /> : <ChevronRightIcon size={12} />}
  </button>
)

const ProjectHead = ({ block, drag, open, onToggle }: { block: ProjectBlock; drag: ProjectDrag; open: boolean; onToggle: () => void }) => {
  const yours = block.rows.filter((item) => item.group === 'you').length
  const working = block.rows.filter((item) => item.group === 'working').length
  if (block.ticket === '')
    return (
      <div className="desk-project">
        <Caret open={open} onToggle={onToggle} label={block.title} />
        <span className="desk-project-title muted">{block.title}</span>
      </div>
    )
  return (
    <div
      className={`desk-project${drag.over?.ticket === block.ticket ? ` drawer-drop-${drag.over.side}` : ''}`}
      draggable
      tabIndex={0}
      onDragStart={(event) => {
        event.dataTransfer.effectAllowed = 'move'
        event.dataTransfer.setData('text/plain', block.ticket)
        drag.start(block.ticket)
      }}
      onDragOver={(event) => {
        if (!drag.dragging || drag.dragging === block.ticket) return
        event.preventDefault()
        drag.hover(block.ticket, sideOf(event))
      }}
      onDrop={(event) => {
        event.preventDefault()
        drag.drop(block.ticket, sideOf(event))
      }}
      onDragEnd={drag.end}
      onKeyDown={(event) => {
        if (!event.altKey || (event.key !== 'ArrowUp' && event.key !== 'ArrowDown')) return
        event.preventDefault()
        drag.nudge(block.ticket, event.key === 'ArrowUp' ? -1 : 1)
      }}
      title="Your priority: drag to move it, or focus it and press ⌥↑ / ⌥↓. The same order as the Projects tab"
    >
      <Caret open={open} onToggle={onToggle} label={block.ticket} />
      <FileDirectoryIcon size={13} className="desk-project-icon" />
      <a className="desk-project-title" href={projectLink(block.ticket)} draggable={false}>
        <span className="hub-code">{block.ticket}</span> {block.title}
      </a>
      <AreaTag project={block.ticket} />
      {working > 0 && (
        <span className="count-badge count-working" title={`${working} with Claude`}>
          <span className="mini-spinner" aria-hidden="true" />
          {working}
        </span>
      )}
      {yours > 0 && (
        <span className="count-badge count-you" title={`${yours} need you`}>
          {yours}
        </span>
      )}
    </div>
  )
}

export const DeskList = ({ projects, drag }: { projects: HubProject[]; drag: ProjectDrag }) => {
  const { items: all, areas: tags, error } = useDesk()
  const waits = useWaits()
  const onlyAwake = useAwakeOnly()
  const key = useCurrentKey()
  const { isClosed, toggleRow } = useDrawer()
  if (!all) return <div className="muted drawer-empty">{error ? `Could not load the desk: ${error}` : 'Loading the desk…'}</div>
  const items = shownOnDesk(all, onlyAwake)
  const sleeping = all.length - all.filter((item) => !item.snoozed).length
  const waiting = waits.filter((wait) => wait.state === 'waiting')
  return (
    <div className="desk" aria-label="Desk">
      <div className="desk-filter" role="radiogroup" aria-label="Which items to show">
        <button role="radio" aria-checked={!onlyAwake} className={onlyAwake ? '' : 'desk-filter-on'} onClick={() => setAwakeOnly(false)} title="Show everything, snoozed items too">
          All
        </button>
        <button role="radio" aria-checked={onlyAwake} className={onlyAwake ? 'desk-filter-on' : ''} onClick={() => setAwakeOnly(true)} title="Hide snoozed items">
          <SunIcon size={12} /> Awake
        </button>
        {waiting.length > 0 && (
          <span className="muted desk-filter-count" title={waiting.map((wait) => `${wait.ticket}: ${wait.reason}`).join('\n')}>
            <HourglassIcon size={11} />{' '}
            {waiting.map((wait, index) => (
              <span key={wait.ticket}>
                {index > 0 ? ', ' : ''}
                <a href={projectLink(wait.ticket)}>{wait.ticket}</a>
              </span>
            ))}{' '}
            waiting, hidden
          </span>
        )}
        {sleeping > 0 && (
          <span className="muted desk-filter-count">
            <MoonIcon size={11} /> {sleeping} snoozed
            {onlyAwake ? ', hidden' : ''}
          </span>
        )}
      </div>
      {error && <div className="muted drawer-empty">Could not refresh: {error}</div>}
      {items.length === 0 && <div className="muted drawer-empty">{all.length > 0 ? 'Nothing awake needs you right now.' : 'Nothing needs you right now.'}</div>}
      {deskAreas(items, tags).map((area) => {
        const closed = isClosed(`desk-area:${area.area}`)
        const yours = area.items.filter((item) => item.group === 'you').length
        return (
          <div key={area.area} className={`desk-area desk-area-${area.area}`}>
            <div className="desk-area-head">
              <Caret open={!closed} onToggle={() => toggleRow(`desk-area:${area.area}`)} label={area.label} />
              <button className="desk-area-title" onClick={() => toggleRow(`desk-area:${area.area}`)} aria-expanded={!closed}>
                {area.label}
              </button>
              <span className="muted desk-area-count">{area.items.length}</span>
              {yours > 0 && (
                <span className="count-badge count-you" title={`${yours} need you`}>
                  {yours}
                </span>
              )}
            </div>
            {!closed && (
              <>
                {blocksOf(area.items, projects).map((block) => (
                  <section key={block.ticket || 'none'} className={`desk-group${drag.dragging === block.ticket && block.ticket ? ' drawer-dragging' : ''}`}>
                    <ProjectHead block={block} drag={drag} open={!isClosed(`desk:${block.ticket || 'none'}`)} onToggle={() => toggleRow(`desk:${block.ticket || 'none'}`)} />
                    {block.rows
                      .filter((item) => !isClosed(`desk:${block.ticket || 'none'}`) || item.key === key)
                      .map((item) => (
                        <DeskRow key={item.key} item={item} current={item.key === key} />
                      ))}
                  </section>
                ))}
              </>
            )}
          </div>
        )
      })}
      <div className="muted drawer-legend">
        Projects in your priority order: drag a project to move it. {keyText('deskNext')} next thing that needs you · {keyText('deskDown', 'deskUp')} move · {keyText('deskDone')} done ·{' '}
        {keyText('deskSnooze')} snooze an hour. An item you opened stays here until you mark it done.
      </div>
    </div>
  )
}
