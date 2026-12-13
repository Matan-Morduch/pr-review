import { useMergeQueue } from '../lib/mergeQueue'
import { withMergeQueue, withRunningClaude } from './hub'
import { useCallback, useEffect, useMemo, useSyncExternalStore } from 'react'
import { addHubProject, fetchActiveRuns, orderHubProjects, fetchHub, fetchOrderingKeys, removeHubProject } from '../api'
import { hiddenStatuses, type Hub, PR_STATUSES, type PrStatus } from './hub'
import { clearNotice, setNotice } from '../lib/notices'
import { keepLoadedProjects } from './keepLoaded'
import { watchTopics } from '../lib/stream/useTopic'

interface Store {
  hub: Hub | null
  loading: boolean
  error: string | null
}

const SNAPSHOT_KEY = 'pr-review.hub'
const DRAWER_KEY = 'pr-review.drawer'

const readStored = <T,>(key: string, fallback: T): T => {
  try {
    const stored = window.localStorage.getItem(key)
    return stored === null ? fallback : (JSON.parse(stored) as T)
  } catch {
    return fallback
  }
}

const remember = (key: string, value: unknown) => {
  try {
    window.localStorage.setItem(key, JSON.stringify(value))
  } catch {
    return
  }
}

let store: Store = { hub: readStored<Hub | null>(SNAPSHOT_KEY, null), loading: false, error: null }
let started = false
const listeners = new Set<() => void>()
const emit = (next: Partial<Store>) => {
  store = { ...store, ...next }
  listeners.forEach((listener) => listener())
}
const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

const HUB_NOTICE = 'hub'
const RETRY_FAILED_MS = 15_000
let hubFailing = false

const hubNotice = (reason: string) => {
  hubFailing = true
  setNotice({
    id: HUB_NOTICE,
    level: 'warning',
    title: 'The list of PRs could not be refreshed',
    text: 'Showing the PRs as last loaded. It refreshes by itself when the connection is back.',
    detail: reason.slice(0, 240),
    actions: [{ label: 'Try now', run: () => void refreshHub(true) }],
  })
}

const run = async (work: () => Promise<Hub>, quietly = false) => {
  if (!quietly) emit({ loading: true })
  try {
    const loaded = await work()
    const hub = keepLoadedProjects(store.hub, loaded)
    remember(SNAPSHOT_KEY, hub)
    emit({ hub, loading: false, error: null })
    if (hub === loaded) {
      hubFailing = false
      clearNotice(HUB_NOTICE)
    }
    else hubNotice(hub.projects.find((project) => project.error)?.error ?? '')
  } catch (failure) {
    const reason = failure instanceof Error ? failure.message : String(failure)
    emit({ loading: false, error: reason })
    hubNotice(reason)
  }
}

export const refreshHub = (fresh: boolean) => run(() => fetchHub(fresh))

const STALE_MS = 60_000
const KEEP_FRESH_MS = 120_000

const refreshIfStale = () => {
  if (document.visibilityState !== 'visible' || store.loading) return
  const age = store.hub ? Date.now() - new Date(store.hub.syncedAt).getTime() : Infinity
  if (hubFailing || !(age < STALE_MS)) void refreshHub(hubFailing)
}

const ORDERING_CHECK_MS = 10_000

let lastOrdering: string | null = null

const refreshWhenOrderingChanged = () => {
  if (document.visibilityState !== 'visible' || store.loading || !store.hub) return
  const prs = store.hub.projects.flatMap((project) => project.prs)
  const keyOf = (pr: { repo: string; number: number }) => `${pr.repo}#${pr.number}`.toLowerCase()
  const tracked = new Set(prs.map(keyOf))
  const shown = prs.filter((pr) => pr.status === 'ordering').map(keyOf).sort().join(' ')
  return fetchOrderingKeys()
    .then(({ keys }) => {
      const now = [...new Set(keys.filter((key) => tracked.has(key)))].sort().join(' ')
      if (now === lastOrdering) return
      lastOrdering = now
      if (now !== shown && !store.loading) void refreshHub(true)
    })
    .catch(() => undefined)
}

let activeRuns: readonly { key: string; kind: string }[] = []
const runListeners = new Set<() => void>()
const subscribeRuns = (listener: () => void) => {
  runListeners.add(listener)
  return () => runListeners.delete(listener)
}
const loadActiveRuns = () => {
  if (document.visibilityState !== 'visible') return
  return fetchActiveRuns()
    .then(({ runs }) => {
      const next = runs.map((run) => ({ key: run.key, kind: run.kind }))
      if (JSON.stringify(next) === JSON.stringify(activeRuns)) return
      activeRuns = next
      runListeners.forEach((listener) => listener())
    })
    .catch(() => undefined)
}

const keepFresh = () => {
  watchTopics(['runs'], () => Promise.all([loadActiveRuns(), refreshWhenOrderingChanged()]), { downMs: ORDERING_CHECK_MS })
  watchTopics(['hub'], () => run(() => fetchHub(false), true), { downMs: KEEP_FRESH_MS, first: false })
  document.addEventListener('visibilitychange', refreshIfStale)
  window.addEventListener('focus', refreshIfStale)
  window.addEventListener('online', refreshIfStale)
  window.setInterval(() => hubFailing && refreshIfStale(), RETRY_FAILED_MS)
}

const disagreed = new Set<string>()

export const refreshHubWhenBehind = (pr: { repo: string; number: number; state: string; headSha: string }) => {
  const known = store.hub?.projects.flatMap((project) => project.prs).find((entry) => entry.repo === pr.repo && entry.number === pr.number)
  if (!known || (known.state === pr.state && known.headSha === pr.headSha)) return
  const seen = `${pr.repo}#${pr.number}:${pr.state}:${pr.headSha}`
  if (disagreed.has(seen) || store.loading) return
  disagreed.add(seen)
  void refreshHub(true)
}

export const useHub = () => {
  const raw = useSyncExternalStore(subscribe, () => store)
  const { entries: merging } = useMergeQueue()
  const runs = useSyncExternalStore(subscribeRuns, () => activeRuns)
  const state = useMemo(() => (raw.hub ? { ...raw, hub: { ...raw.hub, projects: withMergeQueue(withRunningClaude(raw.hub.projects, runs), merging) } } : raw), [raw, merging, runs])
  useEffect(() => {
    if (started) return
    started = true
    void refreshHub(false)
    keepFresh()
  }, [])
  const add = useCallback((ticket: string) => run(() => addHubProject(ticket)), [])
  const reorder = useCallback((order: string[]) => {
    if (!store.hub) return
    const position = (ticket: string) => order.indexOf(ticket)
    const hub = { ...store.hub, projects: [...store.hub.projects].sort((left, right) => position(left.ticket) - position(right.ticket)) }
    remember(SNAPSHOT_KEY, hub)
    emit({ hub })
    void orderHubProjects(order).catch(() => undefined)
  }, [])
  const remove = useCallback((ticket: string) => run(() => removeHubProject(ticket)), [])
  return { ...state, refresh: refreshHub, add, remove, reorder }
}

interface DrawerState {
  open: boolean
  closed: string[]
}

let drawer: DrawerState = { open: false, closed: [], ...readStored<Partial<DrawerState>>(DRAWER_KEY, {}) }
const drawerListeners = new Set<() => void>()
const setDrawer = (next: DrawerState) => {
  drawer = next
  remember(DRAWER_KEY, next)
  drawerListeners.forEach((listener) => listener())
}

export const useDrawer = () => {
  const state = useSyncExternalStore(
    (listener) => {
      drawerListeners.add(listener)
      return () => drawerListeners.delete(listener)
    },
    () => drawer,
  )
  useEffect(() => {
    document.body.classList.toggle('drawer-open', state.open)
  }, [state.open])
  return {
    open: state.open,
    toggle: () => setDrawer({ ...drawer, open: !drawer.open }),
    isClosed: (key: string) => state.closed.includes(key),
    toggleRow: (key: string) =>
      setDrawer({ ...drawer, closed: drawer.closed.includes(key) ? drawer.closed.filter((entry) => entry !== key) : [...drawer.closed, key] }),
  }
}

const FILTER_KEY = 'pr-review.hub-shown-statuses'

let shownStatuses: PrStatus[] = readStored<string[]>(FILTER_KEY, []).filter((status): status is PrStatus =>
  (PR_STATUSES as readonly string[]).includes(status),
)
const filterListeners = new Set<() => void>()
const setShown = (next: PrStatus[]) => {
  shownStatuses = next
  remember(FILTER_KEY, next)
  filterListeners.forEach((listener) => listener())
}

export const useStatusFilter = () => {
  const selected = useSyncExternalStore(
    (listener) => {
      filterListeners.add(listener)
      return () => filterListeners.delete(listener)
    },
    () => shownStatuses,
  )
  const hidden = useMemo(() => hiddenStatuses(selected), [selected])
  return {
    selected,
    hidden,
    toggle: (status: PrStatus) => setShown(selected.includes(status) ? selected.filter((entry) => entry !== status) : [...selected, status]),
    clear: () => setShown([]),
  }
}
