import { PinIcon, PinSlashIcon } from '@primer/octicons-react'
import { createContext, type DragEvent, type KeyboardEvent, memo, type MouseEvent, type ReactNode, useContext, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react'
import { type Favorite, favoriteKey, isFavorite, moveNextTo, prRef } from '../../hub/favorites'
import { type DropSide, sideOf } from '../../hub/projectDrag'
import { useInbox } from '../../hub/useDesk'
import { useFavorites } from '../../hub/useFavorites'
import type { HubPr } from '../../hub/hub'
import { useHub } from '../../hub/useHub'
import { openPage } from '../../lib/pageHistory'
import { bugId, featureId } from '../ids'
import { projectLink } from '../inboxProject'
import { type Priorities, PRIORITY_NAME, priorityOf } from '../../hub/priority'
import { Mark, Tag } from '../ui/kit'
import { withNames } from '../../hub/names'
import { useNames } from '../../hub/useNames'
import { SideMenu, type MenuTarget } from './SideMenu'
import { CountBadge } from './CountBadge'
import { useResource } from './api'
import type { WorkItemView } from '../itemTypes'
import { grownTasks } from '../grown'
import { doneTickets } from '../itemDone'
import { itemLink, prLink } from './routes'
import { useWaits } from '../../hub/useWaits'
import { type Current, cutSection, DEEPEST, findProjects, firstFound, isOpen, mergedText, needsOf, needsText, outsideFound, type Pin, type PlacedLine, placedUnder, projectKey, projectOfCurrent, prSaid, projectWord, prsText, prWord, railStyle, type Said, saidOfPrs, sectionOf, sideProject, type SideProject, sideTitle, topProjects, type ShownProject, type TreeAsk, treeOf, withInboxProjects } from './sideProjects'
import { setQuery, toggleAll, toggleMerged, toggleOpen, useSideView } from './useSideView'
import './projects.css'
import { Caret } from '../ui/Caret'

const nameOf = ({ ticket, title }: { ticket: string; title: string }) => (title === ticket || !title ? ticket : title)
const Grown = createContext<ReadonlyMap<string, string>>(new Map())
const Placed = createContext<ReadonlyMap<string, PlacedLine[]>>(new Map())
const Levels = createContext<Priorities>({})
const NO_LEVELS: Priorities = {}
const NONE: PlacedLine[] = []
const NO_PRS: HubPr[] = []
const isCurrentPr = (ref: string, current: string | null) => current !== null && ref.toLowerCase() === current.toLowerCase()

/* ---------- the tree ---------- */

const TreeView = memo(({ project, said, current, only = null, unfolded, mergedKey }: { project: Pick<ShownProject, 'ticket' | 'title' | 'tickets' | 'prs' | 'untracked'>; said: ReadonlyMap<string, Said>; current: string | null; only?: TreeAsk['only']; unfolded: boolean; mergedKey: string }) => {
  const tree = useMemo(() => treeOf(project, { unfolded, current, only }), [project, unfolded, current, only])
  return (
    <ul className="sf-tree" aria-label={`PRs of ${nameOf(project)}`}>
      {tree.merged > 0 && (
        <li>
          <button type="button" className="sf-tree-merged" aria-expanded={!tree.folded} onClick={() => toggleMerged(mergedKey)} data-repeat>
            <Mark tone="done" words="done" /> {tree.merged} merged <Caret open={!tree.folded} />
          </button>
        </li>
      )}
      {tree.lines.map(({ key, pr, ticket, ...place }) => {
        if (!pr)
          return (
            <li key={key} className="sf-tree-ticket" style={railStyle(place)}>
              {ticket && project.untracked && (
                <p title={`Sub-ticket ${ticket.id}: ${ticket.title}`}>
                  <span>{ticket.id}</span> {ticket.title}
                </p>
              )}
              {ticket && !project.untracked && (
                <a href={itemLink(ticket.bug ? bugId(ticket.id) : featureId(ticket.id))} title={`${ticket.bug ? 'Bug' : 'Sub-ticket'} ${ticket.id}: ${ticket.title}`}>
                  <span>{ticket.id}</span> {ticket.title}
                </a>
              )}
            </li>
          )
        const ref = prRef(pr)
        const on = isCurrentPr(ref, current)
        const { tone, words } = prSaid(pr, said)
        return (
          <li key={key} className={on ? 'sf-tree-pr on' : 'sf-tree-pr'} style={railStyle(place)} data-level={place.level}>
            <Mark tone={tone} words={words} />
            <a href={prLink(pr.repo, pr.number)} aria-current={on ? 'page' : undefined} title={[`#${pr.number} ${pr.title}`, words, pr.parent !== null && `Built on #${pr.parent}`].filter(Boolean).join('\n')}>
              {place.level > DEEPEST && (
                <span className="sf-tree-level" title={`Number ${place.level + 1} in the stack`}>
                  {place.level + 1}
                </span>
              )}
              <span className="sf-tree-number">
                #{pr.number}
                {prWord(pr, said) && ` · ${prWord(pr, said)}`}
              </span>{' '}
              {sideTitle(pr.title)}
            </a>
          </li>
        )
      })}
    </ul>
  )
})

/* ---------- one row ---------- */

const PinButton = ({ favorite, name }: { favorite: Favorite; name: string }) => {
  const favorites = useFavorites()
  const on = favorites.has(favorite)
  return (
    <button type="button" className="sf-side-pin" disabled={!favorites.loaded} aria-pressed={on} aria-label={`${on ? 'Unpin' : 'Pin'} ${name}`} title={on ? 'Unpin' : 'Pin: keep it on top'} onClick={() => favorites.toggle(favorite)}>
      {on ? <PinSlashIcon size={14} /> : <PinIcon size={14} />}
    </button>
  )
}

interface RowProps {
  favorite: Favorite | null
  mark: ReactNode
  name: string
  href: string
  title: string
  on: boolean
  badge?: ReactNode
  tag?: string | null
  open: boolean | null
  onToggle?: () => void
  opens?: string
  ticket?: string
}

const OpenMenu = createContext<(event: MouseEvent, target: MenuTarget) => void>(() => undefined)

// One line a row: the rest is in its tooltip, and a right click renames or pins it.
const RowView = ({ favorite, mark, name, href, title, on, badge, tag, open, onToggle, opens, ticket }: RowProps) => {
  const openMenu = useContext(OpenMenu)
  return (
    <div className={on ? 'sf-side-row on' : 'sf-side-row'} onContextMenu={ticket ? (event) => openMenu(event, { ticket, name, favorite, href }) : undefined}>
    {open === null ? (
      <span />
    ) : (
      <button type="button" className="sf-side-caret" aria-expanded={open} aria-label={`${open ? 'Hide' : 'Show'} the PRs of ${opens}`} onClick={onToggle} data-repeat>
        <Caret open={open} />
      </button>
    )}
    {mark}
    <a href={href} title={title} aria-current={on ? 'page' : undefined}>
      <span className="sf-side-name">{name}</span>
      {tag && <Tag>{tag}</Tag>}
    </a>
    {badge}
    {favorite && <PinButton favorite={favorite} name={name} />}
    </div>
  )
}

interface ProjectRowProps {
  side: SideProject
  open: boolean
  unfolded: boolean
  said: ReadonlyMap<string, Said>
  current: string | null
  on: boolean
  only?: TreeAsk['only']
  onToggle: (key: string) => void
}

const ProjectRow = memo(({ side, open, unfolded, said, current, on, only = null, onToggle }: ProjectRowProps) => {
  const { project, needs, tone, words } = side
  const name = nameOf(project)
  const key = projectKey(project.ticket)
  const full = name === project.ticket ? name : `${project.ticket} ${name}`
  const grown = useContext(Grown)
  const placed = useContext(Placed).get(project.ticket) ?? NONE
  const wait = useWaits().find((candidate) => candidate.ticket === project.ticket && candidate.state === 'waiting')
  const level = priorityOf(useContext(Levels), project.ticket)
  const quiet = wait !== undefined && needs.blocked === 0
  const canOpen = side.total > 0 || placed.length > 0 || (only !== null && only !== undefined)
  return (
    <>
      <RowView
        favorite={project.untracked ? null : { kind: 'ticket', id: project.ticket }}
        mark={<Mark tone={quiet ? 'waiting' : tone} words={quiet ? 'waits for an answer' : words} />}
        name={name}
        href={projectLink(project, grown)}
        title={[full, project.untracked ? (grown.has(project.ticket) ? 'not tracked yet: opens the task it grew from' : 'not tracked yet') : mergedText(side), level !== 'normal' && `${PRIORITY_NAME[level]} priority`, wait && `waits for an answer: ${wait.reason}`, needsText(needs)].filter(Boolean).join('\n')}
        ticket={project.untracked ? undefined : project.ticket}
        on={on}
        tag={level === 'normal' ? null : PRIORITY_NAME[level]}
        badge={needs.blocked > 0 ? <CountBadge ticket={project.ticket} count={needs.blocked} /> : !quiet && projectWord(side) && <small className="sf-side-word">{projectWord(side)}</small>}
        open={canOpen ? open : null}
        onToggle={() => onToggle(key)}
        opens={full}
      />
      {open && canOpen && <TreeView project={project} said={said} current={current} only={only} unfolded={unfolded} mergedKey={key} />}
      {open && placed.length > 0 && (
        <ul className="sf-tree" aria-label={`Work under ${name}`}>
          {placed.map((line) => (
            <li key={line.id} className="sf-tree-ticket" style={railStyle({ level: 0, rails: [], elbow: null, stem: false })}>
              <a href={itemLink(line.id)} title={line.title}>
                {line.title}
              </a>
            </li>
          ))}
        </ul>
      )}
    </>
  )
})

/* ---------- pinned ones, in your order ---------- */

const Pins = ({ pins, children }: { pins: Pin[]; children: (pin: Pin) => ReactNode }) => {
  const favorites = useFavorites()
  const list = useRef<HTMLUListElement>(null)
  const moved = useRef<string | null>(null)
  const [dragged, setDragged] = useState<string | null>(null)
  const [over, setOver] = useState<{ key: string; side: DropSide } | null>(null)
  const move = (key: string, target: string, side: DropSide) => favorites.order(moveNextTo(favorites.items.map(favoriteKey), key, target, side))
  useEffect(() => {
    // Moving the row takes the focus away, and the next ⌥↑ needs it.
    if (moved.current) list.current?.querySelector<HTMLElement>(`[data-pin="${CSS.escape(moved.current)}"] .sf-side-row > a:not(.sf-count)`)?.focus()
    moved.current = null
  }, [pins])
  const onKey = (event: KeyboardEvent, key: string) => {
    if (!event.altKey || (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') || (event.target as Element).closest('.sf-tree')) return
    event.preventDefault()
    event.stopPropagation()
    const up = event.key === 'ArrowUp'
    const target = pins[pins.findIndex((pin) => pin.key === key) + (up ? -1 : 1)]
    if (!target) return
    moved.current = key
    move(key, target.key, up ? 'above' : 'below')
  }
  const end = () => {
    setDragged(null)
    setOver(null)
  }
  const onOver = (event: DragEvent<HTMLElement>, key: string) => {
    if (!dragged) return
    event.preventDefault()
    const side = sideOf(event)
    if (over?.key !== key || over.side !== side) setOver({ key, side })
  }
  return (
    <ul className="sf-side-list" ref={list} aria-label="Pinned">
      {pins.map((pin) => (
        <li
          key={pin.key}
          data-pin={pin.key}
          className={[dragged === pin.key && 'dragged', over?.key === pin.key && dragged !== pin.key && `drop-${over.side}`].filter(Boolean).join(' ') || undefined}
          draggable
          onDragStart={(event) => {
            event.dataTransfer.effectAllowed = 'move'
            event.dataTransfer.setData('text/plain', pin.key)
            setDragged(pin.key)
          }}
          onDragOver={(event) => onOver(event, pin.key)}
          onDragEnd={end}
          onDrop={(event) => {
            event.preventDefault()
            if (dragged) move(dragged, pin.key, sideOf(event))
            end()
          }}
          onKeyDown={(event) => onKey(event, pin.key)}
        >
          {children(pin)}
        </li>
      ))}
    </ul>
  )
}

/* ---------- the section ---------- */


export const Projects = memo(({ project = null, pr = null, autoFocus = false }: Partial<Current> & { autoFocus?: boolean }) => {
  const { hub } = useHub()
  const inbox = useInbox()
  const favorites = useFavorites()
  const { view, query } = useSideView()
  const asked = useDeferredValue(query.trim())
  const [flipped, setFlipped] = useState<{ query: string; keys: string[] }>({ query: '', keys: [] })
  const holder = useRef<HTMLElement>(null)
  const { names } = useNames()
  const linear = useMemo(() => withInboxProjects(topProjects(hub?.projects ?? []), hub && inbox), [hub, inbox])
  const projects = useMemo(() => withNames(linear, names), [linear, names])
  const untrackedTickets = useMemo(() => new Set(linear.filter((entry) => entry.untracked).map((entry) => entry.ticket)), [linear])
  const items = useResource<{ items: WorkItemView[] }>('/items', 120_000).data?.items
  const levels = useResource<{ projects: Priorities }>('/priorities').data?.projects ?? NO_LEVELS
  const grown = useMemo(() => grownTasks(items ?? [], untrackedTickets), [items, untrackedTickets])
  const placed = useMemo(() => placedUnder(items ?? []), [items])
  const [menu, setMenu] = useState<{ x: number; y: number; target: MenuTarget } | null>(null)
  const openMenu = useMemo(() => (event: MouseEvent, target: MenuTarget) => (event.preventDefault(), setMenu({ x: event.clientX, y: event.clientY, target })), [])
  const linearTitle = (ticket: string) => linear.find((entry) => entry.ticket === ticket)?.title ?? linear.flatMap((entry) => entry.tickets).find((entry) => entry.id === ticket)?.title ?? ticket
  const needs = useMemo(() => needsOf(inbox), [inbox])
  const said = useMemo(() => saidOfPrs(inbox), [inbox])
  const saidByRows = useMemo(() => saidOfPrs(inbox, true), [inbox])
  const saidOf = (shown: ShownProject) => (shown.untracked ? saidByRows : said)
  const viewing = useMemo(() => projectOfCurrent(projects, { project, pr }), [projects, project, pr])
  const viewer = hub?.viewer ?? ''
  const done = useMemo(() => doneTickets(items ?? []), [items])
  const outside = useResource<{ prs: HubPr[] }>('/pinned-prs', 120_000).data?.prs ?? NO_PRS
  const section = useMemo(() => sectionOf(projects, favorites.items, needs, viewing, viewer, done, outside), [projects, favorites.items, needs, viewing, viewer, done, outside])
  const found = useMemo(() => (asked ? findProjects(projects, needs, asked) : null), [projects, needs, asked])
  const alone = useMemo(() => (asked ? outsideFound(outside.filter((entry) => entry.state !== 'closed' && isFavorite(favorites.items, { kind: 'pr', ref: prRef(entry) })), asked) : []), [outside, favorites.items, asked])
  const short = useMemo(() => cutSection(section, viewing), [section, viewing])
  const shown = view.all ? { ...short, ...section } : short
  const toggle = useMemo(() => (key: string) => toggleOpen(key, viewing), [viewing])
  const flips = flipped.query === asked ? flipped.keys : []
  const flip = useMemo(() => (key: string) => setFlipped((before) => ({ query: asked, keys: before.query !== asked ? [key] : before.keys.includes(key) ? before.keys.filter((entry) => entry !== key) : [...before.keys, key] })), [asked])

  const loaded = hub !== null
  useEffect(() => {
    holder.current?.querySelector('[aria-current="page"]')?.scrollIntoView({ block: 'nearest' })
  }, [project, pr, loaded])

  const row = (side: SideProject) => {
    const key = projectKey(side.project.ticket)
    return <ProjectRow side={side} open={isOpen(view, key, viewing)} unfolded={view.unfolded.includes(key)} said={saidOf(side.project)} current={pr} on={pr === null && viewing === side.project.ticket} onToggle={toggle} />
  }
  const rows = (list: SideProject[], label: string) =>
    list.length > 0 && (
      <>
        <h3>{label}</h3>
        <ul className="sf-side-list" aria-label={label}>
          {list.map((side) => (
            <li key={side.project.ticket} data-project={side.project.ticket}>
              {row(side)}
            </li>
          ))}
        </ul>
      </>
    )
  const prRow = (entry: HubPr, where: string | null) => {
    const { tone, words } = entry.headSha || where ? prSaid(entry, said) : { tone: 'waiting' as const, words: 'GitHub did not answer for it yet' }
    return <RowView favorite={{ kind: 'pr', ref: prRef(entry) }} mark={<Mark tone={tone} words={words} />} name={sideTitle(entry.title)} href={prLink(entry.repo, entry.number)} title={[`#${entry.number} ${entry.title}`, where ?? (entry.author && `by ${entry.author}`), words].filter(Boolean).join('\n')} badge={prWord(entry, said) && <small className="sf-side-word">{prWord(entry, said)}</small>} on={isCurrentPr(prRef(entry), pr)} open={null} />
  }
  const pinRow = (pin: Pin) => {
    if (pin.kind === 'project') return row(pin.side)
    if (pin.kind === 'pr') return prRow(pin.entry.pr, pin.project && `in ${nameOf(pin.project)}`)
    const under = nameOf(pin.project)
    const { ticket, prs } = pin.entry
    const side = sideProject({ ...pin.project, ticket: ticket.id, tickets: pin.project.tickets.filter((entry) => entry.id === ticket.id), prs })
    const open = isOpen(view, pin.key, null)
    const bug = pin.project.tickets.find((entry) => entry.id === ticket.id)?.bug
    return (
      <>
        <RowView favorite={pin.entry.favorite} mark={<Mark tone={side.tone} words={side.words} />} name={ticket.title} href={itemLink(bug ? bugId(ticket.id) : featureId(ticket.id))} title={`${bug ? 'Bug' : 'Sub-ticket'} ${ticket.id}: ${ticket.title}\nin ${under}\n${mergedText(side)}`} ticket={ticket.id} badge={projectWord(side) && <small className="sf-side-word">{projectWord(side)}</small>} on={false} open={prs.length > 0 ? open : null} onToggle={() => toggle(pin.key)} opens={`${ticket.id} ${ticket.title}`} />
        {open && prs.length > 0 && <TreeView project={{ ...pin.project, ticket: ticket.id, title: ticket.title, tickets: [], prs }} said={said} current={pr} unfolded={view.unfolded.includes(pin.key)} mergedKey={pin.key} />}
      </>
    )
  }
  const enter = () => {
    const first = firstFound(found ?? [])
    if (!first) return alone[0] && openPage(prLink(alone[0].repo, alone[0].number))
    if ('project' in first) return openPage(projectLink(first.project, grown))
    const [repo, number] = first.pr.split('#')
    openPage(prLink(repo, Number(number)))
  }

  return (
    <Grown.Provider value={grown}>
    <Placed.Provider value={placed}>
    <Levels.Provider value={levels}>
    <OpenMenu.Provider value={openMenu}>
      <section className="sf-projects" aria-label="Projects" ref={holder}>
      <h2>Projects</h2>
      <input
        type="search"
        value={query}
        autoFocus={autoFocus}
        placeholder="Filter projects and PRs"
        aria-label="Filter projects and PRs"
        title="Name, ticket, PR number or title. Esc empties the box, Enter opens the first one."
        onChange={(event) => setQuery(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter') enter()
          if (event.key !== 'Escape' || query === '') return
          event.preventDefault()
          event.stopPropagation()
          setQuery('')
        }}
      />
      {!hub && <p className="sf-side-note">Loading the projects…</p>}
      {hub && projects.length === 0 && <p className="sf-side-note">No projects yet. New… › Feature starts or tracks one.</p>}
      {found && (
        <>
          <p className="sf-side-note" role="status">
            {found.length + alone.length === 0 ? `No project or PR matches "${asked}".` : [found.length > 0 && `${found.length} project${found.length === 1 ? '' : 's'}`, alone.length > 0 && `${alone.length} pinned PR${alone.length === 1 ? '' : 's'}`].filter(Boolean).join(' and ') + ' found'}
          </p>
          <ul className="sf-side-list" aria-label="Found">
            {alone.map((entry) => (
              <li key={prRef(entry)}>{prRow(entry, null)}</li>
            ))}
            {found.map(({ side, only, opens, inside }) => {
              const key = projectKey(side.project.ticket)
              const open = opens !== flips.includes(key)
              return (
                <li key={key} data-project={side.project.ticket}>
                  <ProjectRow side={side} open={open} only={only} unfolded={view.unfolded.includes(key)} said={saidOf(side.project)} current={pr} on={pr === null && viewing === side.project.ticket} onToggle={flip} />
                  {!open && inside > 0 && <p className="sf-side-note sf-side-inside">{prsText(inside)} found in it</p>}
                </li>
              )
            })}
          </ul>
        </>
      )}
      {!found && (
        <>
          {shown.pinned.length > 0 && (
            <>
              <h3>Pinned</h3>
              <Pins pins={shown.pinned}>{pinRow}</Pins>
            </>
          )}
          {rows(shown.blocked, 'Needs you')}
          {rows(shown.active, 'Active')}
          {short.hidden > 0 && (
            <button type="button" className="sf-side-more" aria-expanded={view.all} onClick={toggleAll}>
              {view.all ? 'Show fewer' : `Show all ${short.count}`}
            </button>
          )}
        </>
      )}
      </section>
      {menu && <SideMenu at={menu} linearTitle={linearTitle(menu.target.ticket)} onClose={() => setMenu(null)} />}
    </OpenMenu.Provider>
    </Levels.Provider>
    </Placed.Provider>
    </Grown.Provider>
  )
})
