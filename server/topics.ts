import { createHash } from 'node:crypto'
import { type StreamMessage, topicsOfFile, type Versions } from '../src/lib/topics.ts'

const TOGETHER_MS = 200
// A working Claude says something every second; a page does not need each line.
const SLOW: Record<string, number> = { activity: 5000 }

type Listener = (message: StreamMessage) => void

export const createTopics = (clock: () => number = Date.now) => {
  const base = clock()
  const versions: Versions = {}
  const due = new Map<string, number>()
  const listeners = new Set<Listener>()
  const written = new Map<string, string>()
  let timer: { at: number; handle: ReturnType<typeof setTimeout> } | null = null

  const unplan = () => {
    if (timer) clearTimeout(timer.handle)
    timer = null
  }

  const plan = () => {
    if (due.size === 0) return unplan()
    const next = Math.min(...due.values())
    if (timer && timer.at <= next) return
    unplan()
    const handle = setTimeout(flush, Math.max(0, next - clock()))
    handle.unref()
    timer = { at: next, handle }
  }

  const flush = () => {
    timer = null
    const now = clock()
    const ready = [...due].filter(([, at]) => at <= now).map(([topic]) => topic)
    ready.forEach((topic) => due.delete(topic))
    if (ready.length > 0) {
      const message: StreamMessage = { type: 'changed', versions: Object.fromEntries(ready.map((topic) => [topic, versions[topic] ?? base])) }
      for (const listener of [...listeners]) listener(message)
    }
    plan()
  }

  const bump = (...topics: string[]): void => {
    const now = clock()
    for (const topic of topics) {
      // The version is the time of the last change, so it keeps growing over a restart of the app.
      versions[topic] = Math.max(now, (versions[topic] ?? base) + 1)
      if (listeners.size > 0 && !due.has(topic)) due.set(topic, now + (SLOW[topic] ?? TOGETHER_MS))
    }
    plan()
  }

  return {
    bump,
    // The same content written again is not a change, so a page that reads cannot wake itself.
    wrote: (relative: string, text: string): void => {
      const topics = topicsOfFile(relative)
      if (topics.length === 0) return
      const hash = createHash('sha1').update(text).digest('base64')
      if (written.get(relative) === hash) return
      written.set(relative, hash)
      bump(...topics)
    },
    listen: (listener: Listener): (() => void) => {
      listeners.add(listener)
      listener({ type: 'hello', now: clock(), base, versions: { ...versions } })
      return () => {
        listeners.delete(listener)
        if (listeners.size > 0) return
        due.clear()
        unplan()
      }
    },
    connections: (): number => listeners.size,
    // Grows whenever one of these topics changed, so a kept answer knows that it is old.
    stampOf: (names: readonly string[]): number => names.reduce((sum, topic) => sum + (versions[topic] ?? 0), 0),
  }
}

const holder = globalThis as { prReviewTopics?: ReturnType<typeof createTopics> }
const topics = (holder.prReviewTopics ??= createTopics())

export const { bump, wrote, listen, connections, stampOf } = topics
export const somebodyLooks = (): boolean => connections() > 0
