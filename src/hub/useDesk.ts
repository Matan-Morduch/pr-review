import { useSyncExternalStore } from 'react'
import { fetchDesk, markDeskItem } from '../api'
import { watchTopics } from '../lib/stream/useTopic'
import { DESK_TOPICS } from '../lib/topics'
import type { InboxView } from '../factory/inboxTypes'
import { inInboxOrder } from '../factory/inboxDesk'
import { type DeskItem, type ProjectAreas } from './desk'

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

export const deskItems = (): DeskItem[] => (state.inbox ? inInboxOrder(state.items ?? [], state.inbox) : [])

export const markDesk = (mark: Parameters<typeof markDeskItem>[0]): Promise<void> => markDeskItem(mark).then(showAnswer).catch(showFailure)

// A mark answers with the whole Inbox, so every count moves with the row you marked.
export const showInbox = (inbox: InboxView) => set({ ...state, inbox, error: null })

export const useInbox = (): InboxView | null => useDesk().inbox
