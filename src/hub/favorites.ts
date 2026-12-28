import type { HubPr, HubProject, HubTicket } from './hub'

export type Favorite = { kind: 'pr'; ref: string } | { kind: 'ticket'; id: string }

export const favoriteKey = (favorite: Favorite) => (favorite.kind === 'pr' ? `pr:${favorite.ref.toLowerCase()}` : `ticket:${favorite.id}`)

export const prRef = (pr: Pick<HubPr, 'repo' | 'number'>) => `${pr.repo}#${pr.number}`

export const isFavorite = (items: readonly Favorite[], favorite: Favorite) => items.some((item) => favoriteKey(item) === favoriteKey(favorite))

export const toggleFavorite = (items: readonly Favorite[], favorite: Favorite): Favorite[] =>
  isFavorite(items, favorite) ? items.filter((item) => favoriteKey(item) !== favoriteKey(favorite)) : [favorite, ...items]

export const moveNextTo = <T>(list: readonly T[], moved: T, target: T, side: 'above' | 'below'): T[] => {
  if (moved === target || !list.includes(moved) || !list.includes(target)) return [...list]
  const rest = list.filter((item) => item !== moved)
  const at = rest.indexOf(target) + (side === 'below' ? 1 : 0)
  return [...rest.slice(0, at), moved, ...rest.slice(at)]
}

type ProjectLike = Pick<HubProject, 'ticket'> & { prs: HubPr[]; tickets: Pick<HubTicket, 'id' | 'title' | 'prs'>[] }

export type ShownFavorite =
  | { kind: 'pr'; key: string; favorite: Favorite; pr: HubPr; project: string | null }
  | { kind: 'ticket'; key: string; favorite: Favorite; ticket: Pick<HubTicket, 'id' | 'title' | 'prs'>; prs: HubPr[]; project: string }

// `outside`: pinned PRs that no tracked project has. What GitHub says of one wins over a project the Inbox made up from its rows.
export const resolveFavorites = (items: readonly Favorite[], projects: readonly ProjectLike[], outside: readonly HubPr[] = []): ShownFavorite[] =>
  items.flatMap((favorite): ShownFavorite[] => {
    if (favorite.kind === 'pr') {
      const alone = outside.find((candidate) => prRef(candidate).toLowerCase() === favorite.ref.toLowerCase())
      if (alone) return alone.state === 'closed' ? [] : [{ kind: 'pr', key: favoriteKey(favorite), favorite, pr: alone, project: null }]
      for (const project of projects) {
        const pr = project.prs.find((candidate) => prRef(candidate).toLowerCase() === favorite.ref.toLowerCase())
        if (pr) return pr.state === 'closed' ? [] : [{ kind: 'pr', key: favoriteKey(favorite), favorite, pr, project: project.ticket }]
      }
      return []
    }
    for (const project of projects) {
      const ticket = project.tickets.find((candidate) => candidate.id === favorite.id)
      if (ticket) return [{ kind: 'ticket', key: favoriteKey(favorite), favorite, ticket, prs: project.prs.filter((pr) => ticket.prs.includes(pr.number) && pr.state !== 'closed'), project: project.ticket }]
    }
    return []
  })
