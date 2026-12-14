import { useSyncExternalStore } from 'react'
import { fetchDesk, markDeskItem, tagProjectArea } from '../api'
import { watchTopics } from '../lib/stream/useTopic'
import { DESK_TOPICS } from '../lib/topics'
import type { InboxView } from '../factory/inboxTypes'
import { inInboxOrder } from '../factory/inboxDesk'
import { type DeskArea, type DeskItem, type ProjectAreas } from './desk'
import { type DeskFilter, deskOrder, deskSections } from './deskSections'

interface DeskState {
  inbox: InboxView | null
  items: DeskItem[] | null
  areas: ProjectAreas
  error: string | null
}

let state: DeskState = { inbox: null, items: null, areas: {}, error: null }
const listeners = new Set<() => void>()
const set = (next: DeskState) => {
  state = next
  listeners.forEach((listener) => listener())
}

const POLL_MS = 8000
let unwatch: (() => void) | null = null
let loading: Promise<void> | null = null

const showAnswer = (answer: { items: DeskItem[]; areas?: ProjectAreas; inbox: InboxView }) => set({ inbox: answer.inbox, items: answer.items, areas: answer.areas ?? {}, error: null })

const showFailure = (failure: unknown) =>
  set({
    ...state,
    error: failure instanceof Error ? failure.message : String(failure),
  })

export const refreshDesk = (): Promise<void> => {
  loading ??= fetchDesk()
    .then(showAnswer)
    .catch(showFailure)
    .finally(() => {
      loading = null
    })
  return loading
}

const subscribe = (listener: () => void) => {
  listeners.add(listener)
  unwatch ??= watchTopics(DESK_TOPICS, refreshDesk, { downMs: POLL_MS })
  return () => {
    listeners.delete(listener)
    if (listeners.size > 0) return
    unwatch?.()
    unwatch = null
  }
}

const current = () => state

export const useDesk = (): DeskState => useSyncExternalStore(subscribe, current)

const FILTER_KEY = 'pr-review.desk-filter'
const LATER_KEY = 'pr-review.desk-later-open'
let filter: DeskFilter = window.localStorage.getItem(FILTER_KEY) === 'you' ? 'you' : 'all'
let laterOpen = window.localStorage.getItem(LATER_KEY) === '1'
const FOLDED_KEY = 'pr-review.desk-folded'
const readFolded = (): ReadonlySet<string> => {
  try {
    const raw: unknown = JSON.parse(window.localStorage.getItem(FOLDED_KEY) ?? '[]')
    return new Set(Array.isArray(raw) ? raw.filter((entry): entry is string => typeof entry === 'string') : [])
  } catch {
    return new Set()
  }
}
let folded = readFolded()
const viewListeners = new Set<() => void>()
const subscribeView = (listener: () => void) => {
  viewListeners.add(listener)
  return () => viewListeners.delete(listener)
}
const emitView = () => viewListeners.forEach((listener) => listener())

export const setDeskFilter = (next: DeskFilter) => {
  filter = next
  window.localStorage.setItem(FILTER_KEY, next)
  emitView()
}

export const toggleLater = () => {
  laterOpen = !laterOpen
  window.localStorage.setItem(LATER_KEY, laterOpen ? '1' : '0')
  emitView()
}

export const toggleFolded = (id: string) => {
  const next = new Set(folded)
  if (next.has(id)) next.delete(id)
  else next.add(id)
  folded = next
  window.localStorage.setItem(FOLDED_KEY, JSON.stringify([...next]))
  emitView()
}

export const useFolded = (): ReadonlySet<string> => useSyncExternalStore(subscribeView, () => folded)

export const useDeskFilter = (): DeskFilter => useSyncExternalStore(subscribeView, () => filter)

export const useLaterOpen = (): boolean => useSyncExternalStore(subscribeView, () => laterOpen)

// An address without a place of the new shell, and no pull request, is a page with the Desk on it.
const onOldPage = () => !['at', 'item', 'pr'].some((name) => new URLSearchParams(window.location.search).has(name))

export const deskItems = (): DeskItem[] => (state.inbox && !onOldPage() ? inInboxOrder(state.items ?? [], state.inbox) : deskOrder(deskSections(state.items ?? [], state.areas, filter), laterOpen, folded))

export const markDesk = (mark: Parameters<typeof markDeskItem>[0]): Promise<void> => markDeskItem(mark).then(showAnswer).catch(showFailure)

export const setProjectArea = (project: string, area: DeskArea | null): Promise<void> => tagProjectArea(project, area).then(showAnswer).catch(showFailure)

// A mark answers with the whole Inbox, so every count moves with the row you marked.
export const showInbox = (inbox: InboxView) => set({ ...state, inbox, error: null })

export const useInbox = (): InboxView | null => useDesk().inbox
