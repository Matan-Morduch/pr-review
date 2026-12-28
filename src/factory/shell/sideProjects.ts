import { isItemDone } from '../itemDone'
import { type Favorite, favoriteKey, prRef, resolveFavorites, type ShownFavorite } from '../../hub/favorites'
import { type HubPr, type HubProject, type HubTicket, prFromUrl, STATUS_LABEL } from '../../hub/hub'
import { isFinished, projectWait } from '../../hub/hubFold'
import { featureId } from '../ids'
import type { InboxRow } from '../inboxTypes'
import { placesOf } from '../projectOf'
import { toneOfPr } from '../prTone'
import type { Tone } from '../ui/kit'

/* ---------- what each project needs ---------- */

export interface Needs {
  blocked: number
  fresh: number
}

type ProjectRow = Pick<InboxRow, 'project' | 'item' | 'place' | 'pr' | 'name'>
// `untracked`: only its Inbox rows know it. Its page is built from those rows, and nothing counts its PRs.
export type ShownProject = HubProject & { untracked?: boolean }
type Row = Pick<InboxRow, 'project' | 'pr' | 'tone' | 'what'>
export interface InboxRows {
  blocked: readonly Row[]
  fresh: readonly Row[]
}

const NOTHING: Needs = { blocked: 0, fresh: 0 }

// The same rows as the project filter of the Inbox counts: a row names the project itself, never a sub-ticket of it.
export const needsOf = (inbox: InboxRows | null): Map<string, Needs> => {
  const needs = new Map<string, Needs>()
  const count = (rows: readonly Row[], kind: keyof Needs) => {
    for (const row of rows) {
      if (row.project === null) continue
      const before = needs.get(row.project) ?? NOTHING
      needs.set(row.project, { ...before, [kind]: before[kind] + 1 })
    }
  }
  count(inbox?.blocked ?? [], 'blocked')
  count(inbox?.fresh ?? [], 'fresh')
  return needs
}

const prOfRow = ({ repo, number }: { repo: string; number: number }, title: string, ticket: string): HubPr => ({ repo, number, title, url: '', author: '', state: 'open', draft: false, baseRef: '', headRef: '', headSha: '', additions: 0, deletions: 0, mergedAt: null, tickets: [ticket], parent: null, status: 'ready', detail: '', behindParent: false, hasSession: false })

// Projects the Inbox has rows of but you do not track: a feature still being planned, and a ticket that only its open PRs name. They need you like any other project.
export const withInboxProjects = (projects: readonly HubProject[], inbox: { blocked: readonly ProjectRow[]; fresh: readonly ProjectRow[] } | null): ShownProject[] => {
  const known = new Set(projects.flatMap((project) => [project.ticket, ...project.tickets.map((ticket) => ticket.id)]))
  const found = new Map<string, ShownProject>()
  for (const { project, item, place, pr, name } of [...(inbox?.blocked ?? []), ...(inbox?.fresh ?? [])]) {
    if (project === null || known.has(project)) continue
    const before = found.get(project) ?? { ticket: project, title: place.project?.name || project, url: '', tickets: [], prs: [], teamPrs: [], error: null, untracked: true }
    const ticket = place.sub?.id ?? project
    const isNew = pr !== null && !before.prs.some((known) => prRef(known) === prRef(pr))
    const tickets = place.sub && pr && !before.tickets.some((entry) => entry.id === ticket) ? [...before.tickets, { id: ticket, title: place.sub.name, state: '', stateType: '', url: '', prs: [], assignee: null }] : before.tickets
    found.set(project, {
      ...before,
      untracked: before.untracked && item !== featureId(project),
      prs: isNew ? [...before.prs, prOfRow(pr, name, ticket)] : before.prs,
      tickets: isNew ? tickets.map((entry) => (entry.id === ticket ? { ...entry, prs: [...entry.prs, pr.number] } : entry)) : tickets,
    })
  }
  return [...projects, ...found.values()]
}

// A sub-ticket you also track by itself is shown under its project, unless that project is finished and out of sight.
export const topProjects = (projects: readonly HubProject[]): HubProject[] => {
  const places = placesOf(projects)
  const byTicket = new Map(projects.map((project) => [project.ticket, project]))
  return projects.filter((project) => {
    const top = byTicket.get(places.of(project.ticket).project?.id ?? project.ticket)
    return !top || top === project || isFinished(top)
  })
}

export interface Said {
  tone: Tone
  words: string
}

// What the Inbox says about a PR wins over its review status, so a stopped merge is not shown as moving.
// Of a project you do not track the Inbox is all there is, so there its new rows speak too.
export const saidOfPrs = (inbox: InboxRows | null, alsoFresh = false): Map<string, Said> => {
  const said = new Map<string, Said>()
  for (const row of [...(inbox?.blocked ?? []), ...(alsoFresh ? (inbox?.fresh ?? []) : [])]) {
    const ref = row.pr && prRef(row.pr).toLowerCase()
    if (ref && !said.has(ref)) said.set(ref, { tone: row.tone, words: row.what })
  }
  return said
}

export const prSaid = (pr: HubPr, said: ReadonlyMap<string, Said>): Said =>
  (pr.state === 'open' ? said.get(prRef(pr).toLowerCase()) : undefined) ?? { tone: toneOfPr(pr), words: pr.behindParent ? 'Needs an update from the PR it is built on' : STATUS_LABEL[pr.status] }

// One short word beside a coloured shape; the grey one needs none.
const PR_WORD: Record<HubPr['status'], string> = { merged: 'merged', closed: 'closed', queued: 'merging', approved: 'approved', changed: 'changed', asks: 'question', claude: 'with Claude', ordering: 'preparing', review: 'in review', ready: 'ready', waiting: '' }
const TONE_WORD: Record<Tone, string> = { you: 'needs you', stopped: 'stopped', moving: 'moving', done: 'done', waiting: '' }

export const prWord = (pr: HubPr, said: ReadonlyMap<string, Said>): string => {
  const inbox = pr.state === 'open' ? said.get(prRef(pr).toLowerCase()) : undefined
  if (inbox) return TONE_WORD[inbox.tone]
  return pr.behindParent ? 'needs an update' : PR_WORD[pr.status]
}

// The count already says "needs you", so a project with one gets no word.
export const projectWord = ({ needs, tone }: Pick<SideProject, 'needs' | 'tone'>): string =>
  needs.blocked > 0 ? '' : { ...TONE_WORD, you: 'new', stopped: 'update' }[tone]

/* ---------- one row per project ---------- */

export interface SideProject {
  project: ShownProject
  needs: Needs
  tone: Tone
  words: string
  merged: number
  total: number
}

const plural = (count: number, one: string) => `${count} ${one}${count === 1 ? '' : 's'}`

const toneOf = (project: ShownProject, needs: Needs, merged: number, total: number): Said => {
  if (needs.blocked > 0) return { tone: 'you', words: 'needs you' }
  if (isFinished(project)) return { tone: 'done', words: 'finished' }
  if (project.untracked) return { tone: 'you', words: 'new for you, nothing waits on it' }
  const tones = new Set(project.prs.map(toneOfPr))
  if (tones.has('stopped')) return { tone: 'stopped', words: 'a pull request needs an update from the one it is built on' }
  if (needs.fresh > 0) return { tone: 'you', words: 'new for you, nothing waits on it' }
  if (tones.has('moving')) return { tone: 'moving', words: 'moving' }
  return total > 0 && merged === total ? { tone: 'done', words: 'all pull requests merged' } : { tone: 'waiting', words: 'waiting' }
}

export const sideProject = (project: ShownProject, needs: Needs = NOTHING): SideProject => {
  const counted = project.prs.filter((pr) => pr.state !== 'closed')
  const merged = counted.filter((pr) => pr.state === 'merged').length
  return { project, needs, ...toneOf(project, needs, merged, counted.length), merged, total: counted.length }
}

export const mergedText = ({ merged, total, project }: Pick<SideProject, 'merged' | 'total'> & { project?: ShownProject }) => (project?.untracked ? 'not tracked' : total === 0 ? 'no PRs yet' : `${merged}/${total} merged`)
export const needsText = ({ blocked, fresh }: Needs) => [blocked > 0 && `${blocked} need${blocked === 1 ? 's' : ''} you`, fresh > 0 && `${fresh} new`].filter(Boolean).join(', ')
export const prsText = (count: number) => plural(count, 'PR')

/* ---------- the section ---------- */

export interface Current {
  project: string | null
  pr: string | null
}

const sameRef = (pr: HubPr, ref: string | null) => ref !== null && prRef(pr).toLowerCase() === ref.toLowerCase()

export const projectOfCurrent = (projects: readonly HubProject[], current: Current): string | null =>
  (projects.find((project) => project.ticket === current.project) ?? projects.find((project) => project.prs.some((pr) => sameRef(pr, current.pr)) || project.tickets.some((ticket) => ticket.id === current.project)))?.ticket ?? null

export type Pin = { kind: 'project'; key: string; side: SideProject } | { kind: 'ticket'; key: string; entry: Extract<ShownFavorite, { kind: 'ticket' }>; project: HubProject } | { kind: 'pr'; key: string; entry: Extract<ShownFavorite, { kind: 'pr' }>; project: HubProject | null }

export interface Section {
  pinned: Pin[]
  blocked: SideProject[]
  active: SideProject[]
}

export const projectKey = (ticket: string) => favoriteKey({ kind: 'ticket', id: ticket })

export const sectionOf = (projects: readonly ShownProject[], favorites: readonly Favorite[], needs: ReadonlyMap<string, Needs>, viewing: string | null, viewer: string, done: ReadonlySet<string> = new Set(), outside: readonly HubPr[] = []): Section => {
  const side = (project: HubProject) => sideProject(project, needs.get(project.ticket))
  const pinned = resolveFavorites(favorites, projects.map((project) => (project.tickets.some((ticket) => ticket.id === project.ticket) ? project : { ...project, tickets: [...project.tickets, { id: project.ticket, title: project.title, prs: [] }] })), outside).flatMap((entry): Pin[] => {
    const project = projects.find((candidate) => candidate.ticket === entry.project)
    if (entry.kind === 'pr') return [{ kind: 'pr', key: entry.key, entry, project: project ?? null }]
    if (!project) return []
    return entry.ticket.id === project.ticket ? [{ kind: 'project', key: entry.key, side: side(project) }] : [{ kind: 'ticket', key: entry.key, entry, project }]
  })
  const taken = new Set(pinned.flatMap((pin) => (pin.kind === 'project' ? [pin.side.project.ticket] : [])))
  // A finished project, and one you do not track, is out of the way unless something in it waits for you. An item you closed or archived is out of the way. The filter finds them all.
  const rest = projects.filter((project) => !taken.has(project.ticket) && !done.has(project.ticket) && (project.ticket === viewing || (!isFinished(project) && !project.untracked) || (needs.get(project.ticket)?.blocked ?? 0) > 0)).map(side)
  const quiet = (entry: SideProject) => (entry.tone === 'done' ? 2 : projectWait(entry.project, viewer) === null ? 0 : 1)
  return {
    pinned,
    blocked: rest.filter((entry) => entry.needs.blocked > 0).sort((left, right) => right.needs.blocked - left.needs.blocked || right.needs.fresh - left.needs.fresh),
    active: rest.filter((entry) => entry.needs.blocked === 0).sort((left, right) => right.needs.fresh - left.needs.fresh || quiet(left) - quiet(right)),
  }
}

export const SHOWN = 12
const ROOM_UNDER_PINS = 4

// Every pinned one is shown. The project you look at is shown too, also when it comes after the cut.
export const cutSection = (section: Section, viewing: string | null): Section & { count: number; hidden: number } => {
  const rest = [...section.blocked, ...section.active]
  const room = Math.max(ROOM_UNDER_PINS, SHOWN - section.pinned.length)
  const kept = new Set(rest.filter((entry, at) => at < room || entry.project.ticket === viewing))
  return { pinned: section.pinned, blocked: section.blocked.filter((entry) => kept.has(entry)), active: section.active.filter((entry) => kept.has(entry)), count: section.pinned.filter((pin) => pin.kind === 'project').length + rest.length, hidden: rest.length - kept.size }
}

/* ---------- the tree of one project ---------- */

type Ticket = Pick<HubTicket, 'id' | 'title'> & { bug?: boolean }

export interface TreeLine {
  key: string
  // How deep in its stack. `rails` are the levels whose line goes on below this row; `elbow` is the level it hangs on.
  level: number
  rails: number[]
  elbow: number | null
  // Something is built on it, so a line goes down from its mark.
  stem: boolean
  pr: HubPr | null
  ticket: Ticket | null
}

export interface Tree {
  merged: number
  folded: boolean
  lines: TreeLine[]
}

const FOLD_FROM = 2

interface TreeRow {
  pr: HubPr
  level: number
  last: boolean
  stem: boolean
  goesOn: number[]
}

// Like `treeRows` of the hub, but the parent has to be in the same repository and a PR is never lost in a circle.
const stackRows = (prs: readonly HubPr[], rootRank: (pr: HubPr) => number): TreeRow[] => {
  const parentKey = (pr: HubPr) => `${pr.repo}#${pr.parent}`
  const known = new Set(prs.map(prRef))
  const children = new Map<string, HubPr[]>()
  const roots: HubPr[] = []
  for (const pr of [...prs].sort((left, right) => left.number - right.number)) {
    if (pr.parent === null || !known.has(parentKey(pr))) roots.push(pr)
    else children.set(parentKey(pr), [...(children.get(parentKey(pr)) ?? []), pr])
  }
  const seen = new Set<string>()
  const rows: TreeRow[] = []
  const walk = (pr: HubPr, level: number, last: boolean, goesOn: number[]) => {
    if (seen.has(prRef(pr))) return
    seen.add(prRef(pr))
    const below = children.get(prRef(pr)) ?? []
    rows.push({ pr, level, last, stem: below.length > 0, goesOn })
    below.forEach((child, at) => walk(child, level + 1, at === below.length - 1, last || level === 0 ? goesOn : [...goesOn, level]))
  }
  for (const root of roots.sort((left, right) => rootRank(left) - rootRank(right))) walk(root, 0, true, [])
  for (const pr of prs) walk(pr, 0, true, [])
  return rows
}

// Hidden PRs leave the stack: what was built on them hangs under the nearest one shown.
const withoutHidden = (prs: readonly HubPr[], shown: ReadonlySet<HubPr>): HubPr[] => {
  const byRef = new Map(prs.map((pr) => [prRef(pr), pr]))
  const parentOf = (pr: HubPr) => byRef.get(`${pr.repo}#${pr.parent}`)
  return prs.filter((pr) => shown.has(pr)).map((pr) => {
    const seen = new Set([pr])
    let parent = parentOf(pr)
    while (parent && !shown.has(parent) && !seen.has(parent)) {
      seen.add(parent)
      parent = parentOf(parent)
    }
    const number = parent && shown.has(parent) ? parent.number : null
    return number === pr.parent ? pr : { ...pr, parent: number }
  })
}

export interface TreeAsk {
  unfolded?: boolean
  current?: string | null
  // Only these PRs, and these sub-tickets also when they have no PR.
  only?: { prs: ReadonlySet<string>; tickets: ReadonlySet<string> } | null
}

export const treeOf = (project: Pick<HubProject, 'ticket' | 'tickets' | 'prs'>, { unfolded = false, current = null, only = null }: TreeAsk = {}): Tree => {
  const asked = project.prs.filter((pr) => (only ? only.prs.has(prRef(pr)) : pr.state !== 'closed' || sameRef(pr, current)))
  const done = asked.filter((pr) => pr.state === 'merged' && !sameRef(pr, current))
  const folds = done.length >= FOLD_FROM && (!only || done.length > 6)
  const folded = folds && !unfolded
  const away = new Set(folded ? done : [])
  const subTickets = project.tickets.filter((ticket) => ticket.id !== project.ticket)
  const ticketOf = (pr: HubPr): HubTicket | null => subTickets.find((ticket) => ticket.prs.includes(pr.number) && (pr.tickets.length === 0 || pr.tickets.includes(ticket.id))) ?? subTickets.find((ticket) => ticket.prs.includes(pr.number)) ?? null
  const rank = (pr: HubPr) => {
    const ticket = ticketOf(pr)
    return ticket ? subTickets.indexOf(ticket) : -1
  }
  const lines: TreeLine[] = []
  let above: string | null = null
  for (const { pr, level, last, stem, goesOn } of stackRows(withoutHidden(asked, new Set(asked.filter((entry) => !away.has(entry)))), rank)) {
    const ticket = ticketOf(pr)
    const key = prRef(pr)
    // Said once, where it changes: the stack itself stays one line from its first PR to its last.
    if ((ticket?.id ?? null) !== above) lines.push({ key: `ticket-${key}`, level, rails: level === 0 ? goesOn : [...goesOn, level], elbow: null, stem: false, pr: null, ticket: ticket ?? { id: project.ticket, title: 'on the project itself' } })
    above = ticket?.id ?? null
    lines.push({ key, level, rails: last || level === 0 ? goesOn : [...goesOn, level], elbow: level === 0 ? null : level, stem, pr, ticket: null })
  }
  for (const ticket of only ? subTickets : []) if (only?.tickets.has(ticket.id) && !lines.some((line) => line.ticket?.id === ticket.id)) lines.push({ key: `ticket-${ticket.id}`, level: 0, rails: [], elbow: null, stem: false, pr: null, ticket })
  return { merged: folds ? done.length : 0, folded, lines }
}

export interface PlacedLine {
  id: string
  title: string
}

// Work without a ticket of its own is under a project only because you put it there.
export const placedUnder = (items: readonly { id: string; title: string; ticket: string | null; project: string | null; workId: string | null; group: string }[]): Map<string, PlacedLine[]> => {
  const placed = new Map<string, PlacedLine[]>()
  for (const item of items) {
    if (!item.project || item.ticket || !item.workId || isItemDone(item)) continue
    placed.set(item.project, [...(placed.get(item.project) ?? []), { id: item.id, title: item.title }])
  }
  return placed
}

/* ---------- indentation ---------- */

// Levels are STEP apart, from --tree-start (projects.css): the middle of the marks of the first level.
const STEP = 12
export const DEEPEST = 6

const at = (offset: number) => `calc(var(--tree-start) + ${offset}px)`
// Where the line of a level runs: through the middle of the marks one level up.
const column = (level: number) => (Math.min(level, DEEPEST) - 1) * STEP

// The lines of the stack, drawn behind the row, so a long title can take two lines. Past the deepest level rows stay in one column.
// A line stops 3 px before a mark: the marks are 8 px wide and high, in the middle of a 12 px column.
export const railStyle = ({ level, rails, elbow, stem }: Pick<TreeLine, 'level' | 'rails' | 'elbow' | 'stem'>) => {
  const lines: [left: number, top: string, width: string, height: string][] = [...new Set(rails.map(column))].map((left) => [left, '0', '1px', '100%'])
  if (elbow !== null) lines.push([column(elbow), '0', '1px', 'var(--sf-elbow)'], [column(elbow), 'var(--sf-elbow)', `${STEP - 7}px`, '1px'])
  if (stem) lines.push([column(level + 1), 'calc(var(--sf-elbow) + 7px)', '1px', '100%'])
  return {
    paddingLeft: at(Math.min(level, DEEPEST) * STEP - 6),
    ...(lines.length > 0 && {
      backgroundImage: lines.map(() => 'linear-gradient(var(--sf-rail), var(--sf-rail))').join(', '),
      backgroundPosition: lines.map(([left, top]) => `${at(left)} ${top}`).join(', '),
      backgroundSize: lines.map(([, , width, height]) => `${width} ${height}`).join(', '),
      backgroundRepeat: 'no-repeat',
    }),
  }
}

/* ---------- the filter ---------- */

export interface Found {
  side: SideProject
  only: TreeAsk['only']
  // PRs and sub-tickets the filter found inside it.
  inside: number
  opens: boolean
}

const OPEN_LINES = 60

const wordsOf = (query: string): string[] => {
  const pasted = prFromUrl(query.trim())
  return pasted ? [`#${pasted.number}`] : query.toLowerCase().split(/\s+/).filter(Boolean)
}

export const findProjects = (projects: readonly ShownProject[], needs: ReadonlyMap<string, Needs>, query: string): Found[] => {
  const words = wordsOf(query)
  const hits = (...texts: string[]) => {
    const text = texts.join(' ').toLowerCase()
    return words.every((word) => text.includes(word))
  }
  const found = projects.flatMap((project) => {
    const own = hits(project.ticket, project.title)
    const tickets = project.tickets.filter((ticket) => ticket.id !== project.ticket && hits(ticket.id, ticket.title))
    const prs = project.prs.filter((pr) => hits(`#${pr.number}`, pr.title) || tickets.some((ticket) => ticket.prs.includes(pr.number)))
    if (!own && tickets.length === 0 && prs.length === 0) return []
    // A name that also matches every PR says nothing about which one you want, so the whole project is the answer.
    const whole = own && tickets.length === 0 && (prs.length === 0 || prs.length === project.prs.length)
    return [{ side: sideProject(project, needs.get(project.ticket)), only: whole ? null : { prs: new Set(prs.map(prRef)), tickets: new Set(tickets.map((ticket) => ticket.id)) }, inside: whole ? 0 : prs.length + tickets.filter((ticket) => ticket.prs.length === 0).length, own }]
  })
  found.sort((left, right) => Number(right.own) - Number(left.own) || Number(isFinished(left.side.project)) - Number(isFinished(right.side.project)) || right.side.needs.blocked - left.side.needs.blocked)
  let lines = 0
  return found.map(({ own: _own, ...entry }) => {
    lines += entry.inside
    return { ...entry, opens: entry.only === null ? found.length === 1 : lines <= OPEN_LINES || entry.inside === lines }
  })
}

export const outsideFound = (prs: readonly HubPr[], query: string): HubPr[] => {
  const words = wordsOf(query)
  return prs.filter((pr) => {
    const text = `#${pr.number} ${pr.title} ${pr.author}`.toLowerCase()
    return words.every((word) => text.includes(word))
  })
}

// Enter in the filter goes to the first PR found, or to the first project.
export const firstFound = (found: readonly Found[]): { project: ShownProject } | { pr: string } | null => {
  const [first] = found
  if (!first) return null
  return first.only && first.only.prs.size === 1 && !found[1] ? { pr: [...first.only.prs][0] } : { project: first.side.project }
}

/* ---------- what is saved ---------- */

export interface SideView {
  // Only what you opened or closed yourself; the project of the open page opens by itself.
  open: Record<string, boolean>
  unfolded: string[]
  all: boolean
}

const stringsOf = (value: unknown): string[] => (Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === 'string') : [])
const parsed = (raw: string | null): unknown => {
  try {
    return JSON.parse(raw ?? 'null')
  } catch {
    return null
  }
}

// `pinned` is what the sidebar saved when it had only pinned items: the keys of the open ones.
export const readView = (raw: string | null, pinned: string | null): SideView => {
  const stored = parsed(raw) as Partial<SideView> | null
  if (typeof stored !== 'object' || stored === null) return { open: Object.fromEntries(stringsOf(parsed(pinned)).map((key) => [key, true])), unfolded: [], all: false }
  const open = typeof stored.open === 'object' && stored.open !== null ? Object.entries(stored.open).filter((entry): entry is [string, boolean] => typeof entry[1] === 'boolean') : []
  return { open: Object.fromEntries(open), unfolded: stringsOf(stored.unfolded), all: stored.all === true }
}

export const isOpen = (view: SideView, key: string, viewing: string | null) => view.open[key] ?? (viewing !== null && key === projectKey(viewing))

export const sideTitle = (title: string) =>
  title
    .replace(/^[a-z]+(\([^)]*\))?!?:\s*/i, '')
    .replace(/\s*\[[A-Za-z][A-Za-z0-9]*-\d+\]/g, '')
    .trim() || title
