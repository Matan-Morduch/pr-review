export const PLACES = ['work', 'activity', 'deploy', 'settings'] as const
export type Place = (typeof PLACES)[number]

export type Route = { at: 'work'; view: string; check?: 'fold' } | { at: 'activity'; view: string } | { at: 'deploy'; setup?: true } | { at: 'settings'; section: string } | { at: 'item'; id: string; show: string | null } | { at: 'setup'; step: string | null }

const ITEM_ID = /^(feature|bug|task|work|pr):[\w.:#/-]{1,200}$/
const WORD = /^[a-z-]{1,30}$/
const word = (value: string | null, fallback: string) => (value && WORD.test(value) ? value : fallback)

// Parts of Settings that are now on the page they belong to. A part that moved inside Settings is found by its page list.
const MOVED_SETTINGS: Partial<Record<string, Route>> = { deploy: { at: 'deploy', setup: true }, projects: { at: 'work', view: 'items' }, inbox: { at: 'work', view: 'items' } }

export const routeOf = (search: string): Route | null => {
  const params = new URLSearchParams(search)
  const item = params.get('item')
  if (item && ITEM_ID.test(item)) return { at: 'item', id: item, show: params.get('show') }
  switch (params.get('at')) {
    case 'work':
      return { at: 'work', view: word(params.get('view'), 'items'), ...(params.get('check') === 'fold' ? { check: 'fold' } : {}) }
    case 'activity':
      return { at: 'activity', view: word(params.get('view'), 'now') }
    case 'deploy':
      return params.get('setup') === '1' ? { at: 'deploy', setup: true } : { at: 'deploy' }
    case 'setup':
      return { at: 'setup', step: params.get('step') }
    case 'settings':
      return MOVED_SETTINGS[params.get('section') ?? ''] ?? { at: 'settings', section: word(params.get('section'), 'autopilot') }
    default:
      return null
  }
}

export const placeLink = (place: Place, extra: Record<string, string> = {}) => `?${new URLSearchParams({ at: place, ...extra })}`
export const itemLink = (id: string, show?: string) => `?${new URLSearchParams({ item: id, ...(show ? { show } : {}) })}`
export const setupLink = (step?: string) => `?${new URLSearchParams({ at: 'setup', ...(step ? { step } : {}) })}`
export const historyLink = (item: string) => placeLink('activity', { view: 'history', history: item })
export const historyItemOf = (search: string): string | null => {
  const item = new URLSearchParams(search).get('history')
  return item && ITEM_ID.test(item) ? item : null
}
export const prLink = (repo: string, number: number) => `?pr=${encodeURIComponent(`${repo}#${number}`)}`
export const placeOf = (route: Route): Place => (route.at === 'item' || route.at === 'setup' ? 'work' : route.at)

// The project or the pull request that is open, for the sidebar.
export const currentOf = (route: Route): { project: string | null; pr: string | null } => {
  const id = route.at === 'item' ? route.id : ''
  return { project: id.startsWith('feature:') ? id.slice('feature:'.length) : null, pr: id.startsWith('pr:') ? id.slice('pr:'.length) : null }
}
