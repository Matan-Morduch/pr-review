import { createContext, useContext } from 'react'

export interface QueuedOrder {
  typesFirst: boolean
  reason: string
  keep?: boolean
  fresh?: boolean
}

export interface QueuedJob {
  id: string
  kind: string
  prompt: string
  text: string
  order?: QueuedOrder
}

export const queueOrder = (queue: readonly QueuedJob[], order: QueuedOrder, id: string): QueuedJob[] => {
  const waiting = queue.find((job) => job.order)
  const job = { id: waiting?.id ?? id, kind: 'order', prompt: '', text: 'Prepare the review', order }
  return waiting ? queue.map((candidate) => (candidate === waiting ? job : candidate)) : [...queue, job]
}

const KEY = 'pr-review.queue:'

export const readQueue = (pr: string): QueuedJob[] => {
  try {
    const stored = JSON.parse(window.sessionStorage.getItem(KEY + pr) ?? '[]') as unknown
    return Array.isArray(stored) ? (stored as QueuedJob[]).filter((job) => typeof job?.kind === 'string' && typeof job.prompt === 'string') : []
  } catch {
    return []
  }
}

export const rememberQueue = (pr: string, queue: QueuedJob[]) => {
  try {
    if (queue.length === 0) window.sessionStorage.removeItem(KEY + pr)
    else window.sessionStorage.setItem(KEY + pr, JSON.stringify(queue))
  } catch {
    return
  }
}

export const placeInQueue = (queue: readonly { kind: string }[], kind: string): number | null => {
  const position = queue.findIndex((job) => job.kind === kind)
  return position === -1 ? null : position + 1
}

const QueueContext = createContext<readonly QueuedJob[]>([])

export const QueueProvider = QueueContext.Provider

export const useQueuePlace = (kind: string): number | null => placeInQueue(useContext(QueueContext), kind)

export const QueuedNote = ({ place }: { place: number }) => (
  <div className="muted queued-note">
    <span className="queued-dot" aria-hidden />
    Queued · {place === 1 ? 'next for Claude' : `${place - 1} request${place === 2 ? '' : 's'} ahead of it`}
  </div>
)

const SideContext = createContext<ReadonlySet<string>>(new Set())

// Questions a copy of Claude answers while the session is busy, by what they are about (ask:12, reply:3).
export const SideProvider = SideContext.Provider

export const useOnTheSide = (about: string): boolean => useContext(SideContext).has(about)
