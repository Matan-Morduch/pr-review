import { useState } from 'react'
import { favoriteKey, moveNextTo, resolveFavorites, type ShownFavorite } from '../../hub/favorites'
import type { HubPr, HubProject, PrStatus } from '../../hub/hub'
import { useFavorites } from '../../hub/useFavorites'
import { Mark, type Tone } from '../ui/kit'
import { itemLink, prLink } from './routes'

const TONE: Record<PrStatus, Tone> = { merged: 'done', closed: 'waiting', queued: 'moving', approved: 'moving', changed: 'you', asks: 'you', claude: 'moving', ordering: 'moving', review: 'you', ready: 'you', waiting: 'waiting' }
export const toneOfPr = (pr: Pick<HubPr, 'status' | 'behindParent'>): Tone => (pr.behindParent ? 'stopped' : TONE[pr.status])

const OPEN_KEY = 'pr-review.pinned-open'
const readOpen = (): string[] => {
  try {
    const stored: unknown = JSON.parse(window.localStorage.getItem(OPEN_KEY) ?? '[]')
    return Array.isArray(stored) ? stored.filter((entry): entry is string => typeof entry === 'string') : []
  } catch {
    return []
  }
}

export const treeRows = (prs: HubPr[]): { pr: HubPr; depth: number }[] => {
  const known = new Set(prs.map((pr) => pr.number))
  const under = (parent: number | null, depth: number, seen: ReadonlySet<number>): { pr: HubPr; depth: number }[] =>
    prs
      .filter((pr) => !seen.has(pr.number) && (parent === null ? pr.parent === null || !known.has(pr.parent) : pr.parent === parent))
      .flatMap((pr) => [{ pr, depth }, ...under(pr.number, depth + 1, new Set([...seen, pr.number]))])
  return under(null, 0, new Set())
}

const shortTitle = (title: string) => title.replace(/\s*\[[A-Z]+-\d+\]\s*$/, '')

export const Pinned = ({ projects }: { projects: HubProject[] }) => {
  const favorites = useFavorites()
  const [open, setOpen] = useState(readOpen)
  const [dragged, setDragged] = useState<string | null>(null)
  const shown = resolveFavorites(favorites.items, projects)
  const keys = favorites.items.map(favoriteKey)
  const toggle = (key: string) => {
    const next = open.includes(key) ? open.filter((entry) => entry !== key) : [...open, key]
    setOpen(next)
    window.localStorage.setItem(OPEN_KEY, JSON.stringify(next))
  }
  const move = (key: string, by: number) => {
    const visible = shown.map((entry) => entry.key)
    const target = visible[visible.indexOf(key) + by]
    if (target) favorites.order(moveNextTo(keys, key, target, by < 0 ? 'above' : 'below'))
  }
  if (shown.length === 0) return <p className="sf-side-note">Pin an item from its ⋯ menu to keep it here.</p>
  const row = (entry: ShownFavorite) => {
    const isOpen = open.includes(entry.key)
    // A project's own ticket pins the whole project, so its tree has every PR.
    const prs = entry.kind === 'pr' ? [] : entry.ticket.id === entry.project ? (projects.find((project) => project.ticket === entry.project)?.prs ?? []).filter((pr) => pr.state !== 'closed') : entry.prs
    const href = entry.kind === 'pr' ? prLink(entry.pr.repo, entry.pr.number) : itemLink(`feature:${entry.ticket.id}`)
    const label = entry.kind === 'pr' ? `#${entry.pr.number} ${shortTitle(entry.pr.title)}` : `${entry.ticket.id} ${entry.ticket.title}`
    return (
      <li
        key={entry.key}
        draggable
        onDragStart={() => setDragged(entry.key)}
        onDragOver={(event) => dragged && event.preventDefault()}
        onDrop={() => {
          if (dragged) favorites.order(moveNextTo(keys, dragged, entry.key, keys.indexOf(dragged) < keys.indexOf(entry.key) ? 'below' : 'above'))
          setDragged(null)
        }}
      >
        <div className="sf-pin">
          {entry.kind === 'ticket' ? (
            <button type="button" aria-expanded={isOpen} aria-label={`${isOpen ? 'Hide' : 'Show'} the PRs of ${entry.ticket.id}`} onClick={() => toggle(entry.key)} data-repeat>
              {isOpen ? '▾' : '▸'}
            </button>
          ) : (
            <Mark tone={toneOfPr(entry.pr)} />
          )}
          <a
            href={href}
            title={label}
            onKeyDown={(event) => {
              if (!event.altKey || (event.key !== 'ArrowUp' && event.key !== 'ArrowDown')) return
              event.preventDefault()
              event.stopPropagation()
              move(entry.key, event.key === 'ArrowUp' ? -1 : 1)
            }}
          >
            {label}
          </a>
        </div>
        {isOpen && entry.kind === 'ticket' && (
          <ul className="sf-pin-tree">
            {treeRows(prs).map(({ pr, depth }) => (
              <li key={pr.number} style={{ paddingLeft: `${8 + Math.min(depth, 6) * 10}px` }}>
                <Mark tone={toneOfPr(pr)} />
                <a href={prLink(pr.repo, pr.number)} title={pr.title}>
                  #{pr.number} {shortTitle(pr.title)}
                </a>
              </li>
            ))}
          </ul>
        )}
      </li>
    )
  }
  return <ul className="sf-pins">{shown.map(row)}</ul>
}
