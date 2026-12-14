import { useWaits } from './useWaits'
import {
  BeakerIcon,
  BugIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  CommentDiscussionIcon,
  FlameIcon,
  GitPullRequestIcon,
  HourglassIcon,
  LightBulbIcon,
  TasklistIcon,
} from '@primer/octicons-react'
import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { ActionButton } from '../components/ActionButton'
import { openPage, pageVisit, subscribeToPages } from '../lib/pageHistory'
import { keyHint, keyPressed, useSettings } from '../lib/settings'
import { inPageChange, setUrlParams, useSearch } from '../lib/urlParam'
import { type DeskArea, type DeskItem, type DeskKind, deskKeyOf, nextYourTurn, stepDesk } from './desk'
import { blockId, type DeskSection, type DeskSectionId, deskSections, laterSummary } from './deskSections'
import { deskItems, markDesk, setDeskFilter, toggleFolded, toggleLater, useDesk, useDeskFilter, useFolded, useLaterOpen } from './useDesk'
import { type HubProject, projectLink } from './hub'
import { clampSnooze, latestSnooze, snoozeChoices, snoozeNote, toLocalInput } from './snooze'
import { onePerPage, onPage } from '../factory/inboxDesk'
import { countOf } from '../factory/inbox/stillReading'
import './desk.css'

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

const COUNT_PREFIX = /^\(\d+\+?\) /

const showCount = (count: string) => {
  const base = document.title.replace(COUNT_PREFIX, '')
  const next = count ? `(${count}) ${base}` : base
  if (next !== document.title) document.title = next
}

// A row can lead to a page that does not say which row it was (a machine, a timer); the next one is then counted from here.
let lastGone: string | null = null

export const DeskWatch = () => {
  useSettings()
  const { items, inbox } = useDesk()
  const key = useCurrentKey()
  const here = items?.find((item) => onPage(item, key)) ?? null
  const yourTurn = inbox ? countOf(inbox) : ''
  const sig = here?.sig
  const fresh = here?.fresh === true
  useEffect(() => {
    if (key)
      void markDesk({
        key,
        action: 'open',
        sig: deskItems().find((item) => onPage(item, key))?.sig,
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
      const list = onePerPage(deskItems())
      const current = list.find((item) => onPage(item, deskKeyOf(window.location.search))) ?? null
      const at = current?.key ?? null
      const go = (item: DeskItem | null) => {
        event.preventDefault()
        if (!item) return
        lastGone = item.key
        goToDesk(item)
      }
      if (keyPressed('deskNext', event, 'always')) return go(nextYourTurn(list, current?.group === 'you' ? at : lastGone))
      if (keyPressed('deskDown', event, 'never')) return go(stepDesk(list, at ?? lastGone, 1))
      if (keyPressed('deskUp', event, 'never')) return go(stepDesk(list, at ?? lastGone, -1))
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

const AREA_PILL: Partial<Record<DeskArea, string>> = { production: 'Production', escalation: 'R&D escalation' }

const DeskRow = ({ item, current, area }: { item: DeskItem; current: boolean; area: DeskArea }) => {
  const Icon = ICON[item.kind]
  const pill = AREA_PILL[area]
  const note = item.snoozedUntil ? snoozeNote(item.snoozedUntil, new Date()) : item.note
  return (
    <div className={`desk-row desk-${item.group}${current ? ' desk-current' : ''}${item.fresh ? ' desk-fresh' : ''}`}>
      <a
        className="desk-main"
        href={item.href}
        aria-current={current ? 'page' : undefined}
        title={item.title}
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
            {pill && <span className={`desk-area-pill desk-area-pill-${area}`}>{pill}</span>}
            <span className="hub-code">{item.code === item.project ? CODE_OF_KIND[item.kind] : item.code}</span>
            {note && <span className="desk-note">{note}</span>}
          </span>
        </span>
      </a>
      <span className="desk-tools">
        {item.snoozed ? (
          <ActionButton className="desk-word" title="Wake it now" onClick={() => markDesk({ key: item.key, action: 'unsnooze' })}>
            Wake
          </ActionButton>
        ) : (
          <SnoozeMenu item={item} />
        )}
        {(item.group === 'you' || item.group === 'new') && (
          <ActionButton className="desk-word" title="Ignore: off Needs you, still under All, until something about it changes" onClick={() => markDesk({ key: item.key, action: 'ignore', sig: item.sig })}>
            Ignore
          </ActionButton>
        )}
        {item.group === 'ignored' && (
          <ActionButton className="desk-word" title="Back to Needs you" onClick={() => markDesk({ key: item.key, action: 'unignore' })}>
            Back
          </ActionButton>
        )}
        <ActionButton className="desk-word" title={`Done: off the desk until something about it changes${keyHint('deskDone')}`} onClick={() => done(item)}>
          Done
        </ActionButton>
      </span>
    </div>
  )
}

const SNOOZE_MENU_HEIGHT = 300

const SnoozeMenu = ({ item }: { item: DeskItem }) => {
  const [open, setOpen] = useState(false)
  const [up, setUp] = useState(false)
  const [custom, setCustom] = useState('')
  const box = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    if (!open) return
    const close = (event: MouseEvent | KeyboardEvent) => {
      if (event instanceof KeyboardEvent ? event.key === 'Escape' : !box.current?.contains(event.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', close)
    document.addEventListener('keydown', close)
    return () => {
      document.removeEventListener('mousedown', close)
      document.removeEventListener('keydown', close)
    }
  }, [open])
  const now = new Date()
  const pick = (until: string) => {
    setOpen(false)
    return snooze(item, until)
  }
  const customUntil = custom ? clampSnooze(new Date(custom), new Date()) : null
  return (
    <span className="desk-snooze" ref={box}>
      <button className="desk-word" title={`Snooze for up to 7 days${keyHint('deskSnooze')} snoozes an hour`} aria-expanded={open}
        onClick={(event) => {
          setUp(event.currentTarget.getBoundingClientRect().bottom + SNOOZE_MENU_HEIGHT > window.innerHeight)
          setOpen(!open)
        }}
      >
        Snooze
      </button>
      {open && (
        <span className={up ? 'desk-snooze-menu desk-snooze-up' : 'desk-snooze-menu'} role="menu">
          {snoozeChoices(now).map((choice) => (
            <ActionButton key={choice.label} role="menuitem" className="desk-snooze-choice" onClick={() => pick(choice.until)}>
              {choice.label}
            </ActionButton>
          ))}
          <span className="desk-snooze-custom">
            <input
              type="datetime-local"
              aria-label="Snooze until"
              value={custom}
              min={toLocalInput(now)}
              max={toLocalInput(latestSnooze(now))}
              onChange={(event) => setCustom(event.target.value)}
            />
            <ActionButton className="desk-word" disabled={!customUntil} onClick={() => customUntil && pick(customUntil.toISOString())}>
              Set
            </ActionButton>
          </span>
        </span>
      )}
    </span>
  )
}

const keyText = (...ids: Parameters<typeof keyHint>) =>
  keyHint(...ids)
    .replace(/[()]/g, '')
    .trim()

const SECTION_HEAD: Record<DeskSectionId, string> = { you: 'Needs you', new: 'New for you', working: 'Claude is working', ignored: 'Ignored', later: 'Later' }

const BlockHead = ({ project, title, count, open, onToggle }: { project: string; title: string; count: number; open: boolean; onToggle: () => void }) => (
  <div className="desk-block-head">
    <button className="desk-block-fold" onClick={onToggle} aria-expanded={open} title={open ? 'Collapse' : `Expand (${count})`}>
      {open ? <ChevronDownIcon size={12} /> : <ChevronRightIcon size={12} />}
    </button>
    {project === '' ? (
      <span className="desk-block-link">No project</span>
    ) : (
      <a className="desk-block-link" href={projectLink(project)} title={title ? `${project} ${title}` : project}>
        <span className="hub-code">{project}</span>
        {title && <span className="desk-block-title">{title}</span>}
      </a>
    )}
    {!open && <span className="desk-block-count">{count}</span>}
  </div>
)

const Blocks = ({ section, titles, current }: { section: DeskSection; titles: Map<string, string>; current: string | null }) => {
  const folded = useFolded()
  return section.blocks.map((block) => {
    const id = blockId(section.id, block.project)
    const open = !folded.has(id)
    const rows = open ? block.rows : block.rows.filter((item) => onPage(item, current))
    return (
      <div key={block.project || 'none'} className="desk-block">
        <BlockHead project={block.project} title={titles.get(block.project) ?? ''} count={block.rows.length} open={open} onToggle={() => toggleFolded(id)} />
        {rows.map((item) => (
          <DeskRow key={item.key} item={item} current={onPage(item, current)} area={section.areaOf(item)} />
        ))}
      </div>
    )
  })
}

export const DeskList = ({ projects }: { projects: HubProject[] }) => {
  const { items: all, areas: tags, error, inbox } = useDesk()
  const waits = useWaits()
  const filter = useDeskFilter()
  const laterOpen = useLaterOpen()
  const key = useCurrentKey()
  if (!all) return <div className="muted drawer-empty">{error ? `Could not load the desk: ${error}` : 'Loading the desk…'}</div>
  const sections = deskSections(all, tags, filter)
  const waiting = waits.filter((wait) => wait.state === 'waiting')
  const titles = new Map(projects.map((project) => [project.ticket, project.title === project.ticket ? '' : project.title]))
  const yours = inbox?.count ?? 0
  const shown = all.filter((item) => item.group !== 'parked').length
  const later = sections.find((section) => section.id === 'later') ?? null
  const summary = laterSummary(all, waiting.length)
  const currentInLater = later?.items.find((item) => onPage(item, key)) ?? null
  return (
    <div className="desk" aria-label="Desk">
      <div className="desk-seg" role="radiogroup" aria-label="Which items to show">
        <button role="radio" aria-checked={filter === 'you'} className={filter === 'you' ? 'desk-seg-on' : ''} onClick={() => setDeskFilter('you')} title="Only what waits for you">
          Needs you · {yours}
        </button>
        <button role="radio" aria-checked={filter === 'all'} className={filter === 'all' ? 'desk-seg-on' : ''} onClick={() => setDeskFilter('all')} title="Also what Claude is working on">
          All · {shown}
        </button>
      </div>
      {error && <div className="muted drawer-empty">Could not refresh: {error}</div>}
      {!sections.some((section) => section.id === 'you') && <div className="muted drawer-empty">Nothing needs you right now.</div>}
      {sections
        .filter((section) => section.id !== 'later')
        .map((section) => (
          <section key={section.id} className={`desk-section desk-section-${section.id}`} aria-label={SECTION_HEAD[section.id]}>
            <div className="desk-section-head">
              <span className="desk-section-dot" aria-hidden="true" />
              {SECTION_HEAD[section.id]}
              <span className="muted">{section.items.length}</span>
            </div>
            <Blocks section={section} titles={titles} current={key} />
          </section>
        ))}
      {summary && (
        <section className="desk-section desk-section-later" aria-label="Later">
          <button className="desk-later-head" onClick={toggleLater} aria-expanded={laterOpen}>
            {laterOpen ? <ChevronDownIcon size={12} /> : <ChevronRightIcon size={12} />}
            <span className="desk-later-label">Later</span>
            <span className="muted">{summary}</span>
          </button>
          {later && laterOpen && <Blocks section={later} titles={titles} current={key} />}
          {later && !laterOpen && currentInLater && <DeskRow item={currentInLater} current area={later.areaOf(currentInLater)} />}
          {laterOpen &&
            waiting.map((wait) => (
              <div key={wait.ticket} className="desk-waiting" title={wait.reason}>
                <HourglassIcon size={12} />
                <a className="hub-code" href={projectLink(wait.ticket)}>
                  {wait.ticket}
                </a>
                <span className="muted">waits for an answer; its items are hidden until then</span>
              </div>
            ))}
        </section>
      )}
      <div className="muted drawer-legend">
        {keyText('deskNext')} next that needs you · {keyText('deskDown', 'deskUp')} move · {keyText('deskDone')} done · {keyText('deskSnooze')} snooze an hour. An item you opened stays
        here until you mark it done. Set project order on the Projects tab.
      </div>
    </div>
  )
}
