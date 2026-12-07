export const projectPrNote = (shown: number, total: number): string => {
  if (total === 0) return 'no PRs yet'
  if (shown === 0) return `all ${total} hidden`
  return shown === total ? `${total} PR${total === 1 ? '' : 's'}` : `${shown} of ${total} PRs`
}

export const DRAWER_TICKETS = 'pr-review.drawer-tickets'

export const DRAWER_TAB = 'pr-review.drawer-tab'
