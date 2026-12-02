export interface PagePlace {
  index: number
  last: number
}

const KEY = 'pr-review.page-history'

export const placeOf = (stateIndex: number | null, stored: PagePlace | null): PagePlace => {
  if (stateIndex !== null) return { index: stateIndex, last: Math.max(stateIndex, stored?.last ?? stateIndex) }
  const index = stored ? stored.index + 1 : 0
  return { index, last: index }
}

const readStored = (): PagePlace | null => {
  try {
    const stored = JSON.parse(window.sessionStorage.getItem(KEY) ?? 'null') as Partial<PagePlace> | null
    return stored && typeof stored.index === 'number' && typeof stored.last === 'number' ? { index: stored.index, last: stored.last } : null
  } catch {
    return null
  }
}

const stateIndexOf = (state: unknown): number | null => {
  const index = (state as { pageIndex?: unknown } | null)?.pageIndex
  return typeof index === 'number' ? index : null
}

let place: PagePlace | null = null

export const pagePlace = (): PagePlace => {
  if (place) return place
  place = placeOf(stateIndexOf(window.history.state), readStored())
  window.history.replaceState({ ...(window.history.state as object | null), pageIndex: place.index }, '')
  try {
    window.sessionStorage.setItem(KEY, JSON.stringify(place))
  } catch {
    return place
  }
  return place
}

const store = (next: PagePlace) => {
  place = next
  try {
    window.sessionStorage.setItem(KEY, JSON.stringify(next))
  } catch {
    return
  }
}

const listeners = new Set<() => void>()
let visit = 0
const announce = () => {
  visit += 1
  listeners.forEach((listener) => listener())
}

export const subscribeToPages = (listener: () => void) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export const pageVisit = () => visit

export const isInAppLink = (href: string, from: Pick<Location, 'origin' | 'pathname'>): string | null => {
  const url = new URL(href, `${from.origin}${from.pathname}`)
  return url.origin === from.origin && url.pathname === from.pathname && url.hash === '' ? url.search : null
}

export const openPage = (search: string) => {
  const index = pagePlace().index + 1
  window.history.pushState({ pageIndex: index }, '', search === '' ? window.location.pathname : search)
  store({ index, last: index })
  window.scrollTo(0, 0)
  announce()
}

export const prOfLink = (href: string, from: Pick<Location, 'origin' | 'pathname'>): string | null => {
  const search = isInAppLink(href, from)
  return search === null ? null : new URLSearchParams(search).get('pr')
}

let listening = false

export const listenForPages = (onPrLinkHover?: (ref: string) => void) => {
  if (listening) return
  listening = true
  pagePlace()
  window.addEventListener('popstate', (event) => {
    const index = stateIndexOf(event.state)
    if (index !== null) store({ index, last: Math.max(index, pagePlace().last) })
    announce()
  })
  window.addEventListener('pageshow', (event) => {
    if (!event.persisted) return
    place = null
    pagePlace()
    announce()
  })
  document.addEventListener('mouseover', (event) => {
    const anchor = (event.target as Element | null)?.closest?.('a[href]')
    if (!(anchor instanceof HTMLAnchorElement) || anchor.contains(event.relatedTarget as Node | null)) return
    const ref = prOfLink(anchor.href, window.location)
    if (ref) onPrLinkHover?.(ref)
  })
  document.addEventListener('click', (event) => {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    const anchor = (event.target as Element | null)?.closest?.('a[href]')
    if (!(anchor instanceof HTMLAnchorElement) || anchor.target || anchor.hasAttribute('download')) return
    const search = isInAppLink(anchor.href, window.location)
    if (search === null) return
    event.preventDefault()
    openPage(search)
  })
}

export const canGoBack = () => pagePlace().index > 0
export const canGoForward = () => pagePlace().index < pagePlace().last
