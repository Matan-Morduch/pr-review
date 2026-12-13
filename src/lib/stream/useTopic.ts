import { useEffect } from 'react'
import type { StreamMessage } from '../topics'
import { type ChannelMessage, createStreamClient, type StreamHost, type WatchOptions } from './client'
import { runStreams } from './openRuns'

const NAME = 'pr-review.stream'
const TICK_MS = 1000
const ROOM = 2

const browserHost = (): StreamHost => {
  const locks = window.isSecureContext && 'locks' in navigator ? navigator.locks : null
  const channel = locks && 'BroadcastChannel' in window ? new BroadcastChannel(NAME) : null
  return {
    now: () => performance.now(),
    visible: () => document.visibilityState === 'visible',
    open: (on) => {
      const source = new EventSource('/api/stream')
      source.onmessage = (event) => on.message(JSON.parse(event.data) as StreamMessage)
      source.onerror = () => on.failed()
      return () => source.close()
    },
    lock: locks && ((signal, work) => locks.request(NAME, { signal }, work)),
    channel: channel && {
      post: (message) => channel.postMessage(message),
      listen: (listener) => {
        channel.onmessage = (event) => listener(event.data as ChannelMessage)
      },
    },
    room: () => runStreams() < ROOM,
  }
}

let client: ReturnType<typeof createStreamClient> | null = null

const shared = () => {
  if (client) return client
  const made = createStreamClient(browserHost())
  client = made
  window.setInterval(made.tick, TICK_MS)
  document.addEventListener('visibilitychange', made.visibilityChanged)
  return made
}

// For stores outside React. Fetches now, then again whenever one of the topics moved.
export const watchTopics = (topics: readonly string[], refetch: () => unknown, options?: WatchOptions): (() => void) => shared().watch(topics, refetch, options)

// The same for a component. `refetch` must be stable (useCallback). Null: watch nothing now.
export const useTopic = (topics: readonly string[] | null, refetch: () => unknown, { downMs, first }: WatchOptions = {}): void => {
  const key = topics === null ? null : topics.join(' ')
  useEffect(() => (key === null ? undefined : watchTopics(key.split(' ').filter(Boolean), refetch, { downMs, first })), [key, refetch, downMs, first])
}
