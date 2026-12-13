import type { StreamMessage, Versions } from '../topics'

const SAFETY_MS = 5 * 60_000
const DOWN_MS = 30_000
const DEAD_AFTER_MS = 45_000
const RETRY_FIRST_MS = 1000
const RETRY_MAX_MS = 30_000
const HUNG_AFTER_MS = 60_000
// The browser's and the server's idea of now can be apart by the time a message travels.
const SLACK_MS = 500

type Hello = Extract<StreamMessage, { type: 'hello' }>
export type ChannelMessage = { type: 'ask' } | { type: 'down' } | { type: 'relay'; message: StreamMessage }

export interface StreamHost {
  now: () => number
  visible: () => boolean
  open: (on: { message: (message: StreamMessage) => void; failed: () => void }) => () => void
  // Runs `work` once no other tab holds the lock, and keeps it until the promise of `work` ends. Null without a secure context.
  lock: ((signal: AbortSignal, work: () => Promise<void>) => Promise<unknown>) | null
  channel: { post: (message: ChannelMessage) => void; listen: (listener: (message: ChannelMessage) => void) => void } | null
  // Without the shared connection: may this page open one of its own now?
  room: () => boolean
}

export interface WatchOptions {
  // How often to fetch while there is no stream, or when no topic says it changed.
  downMs?: number
  // Fetch once right away. On unless the caller did that itself.
  first?: boolean
}

interface Entry {
  topics: readonly string[]
  refetch: () => unknown
  downMs: number
  startedAt: number
  seen: number[] | null
  runningSince: number | null
  again: boolean
}

export const createStreamClient = (host: StreamHost) => {
  const entries = new Set<Entry>()
  let base: number | null = null
  let versions: Versions = {}
  let serverAhead = 0
  let shownAt = host.now()
  let wasVisible = host.visible()
  let close: (() => void) | null = null
  let heardAt = -Infinity
  let retryAt = 0
  let tries = 0
  let waiting: AbortController | null = null
  let release: (() => void) | null = null

  const sharing = () => host.lock !== null && host.channel !== null
  const leading = () => (sharing() ? release !== null : true)
  const live = () => base !== null && host.now() - heardAt < DEAD_AFTER_MS && (leading() ? close !== null : true)
  const versionsOf = (topics: readonly string[]): number[] | null => (base === null ? null : topics.map((topic) => versions[topic] ?? base ?? 0))

  const busy = (entry: Entry) => entry.runningSince !== null && host.now() - entry.runningSince < HUNG_AFTER_MS

  const run = (entry: Entry) => {
    entry.startedAt = host.now()
    entry.seen = versionsOf(entry.topics)
    if (busy(entry)) {
      entry.again = true
      return
    }
    const since = host.now()
    entry.runningSince = since
    entry.again = false
    const done = () => {
      if (entry.runningSince !== since) return
      entry.runningSince = null
      if (entry.again && entries.has(entry)) run(entry)
    }
    try {
      Promise.resolve(entry.refetch()).then(done, done)
    } catch {
      done()
    }
  }

  const moved = (entry: Entry): boolean => {
    const now = versionsOf(entry.topics)
    if (now === null) return false
    if (entry.seen !== null) return now.some((version, index) => version !== entry.seen?.[index])
    // Fetched before the first word from the server: only what changed since then counts.
    const fetchedAt = entry.startedAt + serverAhead - SLACK_MS
    entry.seen = now
    return now.some((version) => version > fetchedAt)
  }

  const check = () => {
    if (!host.visible()) return
    for (const entry of [...entries]) if (moved(entry)) run(entry)
  }

  const take = (message: StreamMessage) => {
    heardAt = host.now()
    if (message.type === 'hello') {
      base = message.base
      versions = message.versions
      serverAhead = message.now - host.now()
    }
    if (message.type === 'changed') versions = { ...versions, ...message.versions }
    if (message.type !== 'beat') check()
  }

  const hello = (): Hello | null => (base === null ? null : { type: 'hello', now: host.now() + serverAhead, base, versions })

  const closeSource = () => {
    close?.()
    close = null
  }

  const failed = () => {
    closeSource()
    heardAt = -Infinity
    retryAt = host.now() + Math.min(RETRY_MAX_MS, RETRY_FIRST_MS * 2 ** tries)
    tries += 1
    if (sharing()) host.channel?.post({ type: 'down' })
  }

  const openSource = () => {
    if (close !== null || host.now() < retryAt) return
    let mine = true
    heardAt = host.now()
    const shut = host.open({
      message: (message) => {
        if (!mine) return
        tries = 0
        take(message)
        if (sharing()) host.channel?.post({ type: 'relay', message })
      },
      failed: () => mine && failed(),
    })
    close = () => {
      mine = false
      shut()
    }
  }

  const askForLock = () => {
    if (waiting || !host.lock) return
    const asked = new AbortController()
    waiting = asked
    const over = () => {
      if (waiting === asked) waiting = null
    }
    host
      .lock(asked.signal, () => {
        // A tab that went away while it stood in line passes the lock on.
        if (asked.signal.aborted || !host.visible()) return Promise.resolve()
        return new Promise<void>((resolve) => {
          release = resolve
          retryAt = 0
          openSource()
        })
      })
      .then(over, over)
    host.channel?.post({ type: 'ask' })
  }

  const letGo = () => {
    closeSource()
    waiting?.abort()
    waiting = null
    release?.()
    release = null
  }

  const settle = () => {
    if (!host.visible() || entries.size === 0) return letGo()
    if (close !== null && host.now() - heardAt >= DEAD_AFTER_MS) failed()
    if (sharing()) {
      if (release) openSource()
      else askForLock()
    } else if (host.room()) openSource()
    else closeSource()
  }

  host.channel?.listen((message) => {
    if (!sharing()) return
    if (message.type === 'ask') {
      const known = leading() && live() ? hello() : null
      if (known) host.channel?.post({ type: 'relay', message: known })
    } else if (!leading()) {
      if (message.type === 'relay') take(message.message)
      else heardAt = -Infinity
    }
  })

  return {
    watch: (topics: readonly string[], refetch: () => unknown, { downMs = DOWN_MS, first = true }: WatchOptions = {}): (() => void) => {
      const entry: Entry = { topics, refetch, downMs, startedAt: host.now(), seen: versionsOf(topics), runningSince: null, again: false }
      entries.add(entry)
      if (first) run(entry)
      settle()
      return () => {
        entries.delete(entry)
        // Going from one page to the next empties the list for a moment; the next tick closes it if it stays empty.
      }
    },
    visibilityChanged: (): void => {
      const visible = host.visible()
      if (visible && !wasVisible) {
        shownAt = host.now()
        retryAt = 0
        tries = 0
      }
      wasVisible = visible
      settle()
      check()
    },
    tick: (): void => {
      settle()
      if (!host.visible()) return
      const now = host.now()
      for (const entry of [...entries]) {
        const every = live() && entry.topics.length > 0 ? SAFETY_MS : entry.downMs
        if (!busy(entry) && now - Math.max(entry.startedAt, shownAt) >= every) run(entry)
      }
    },
    state: () => ({ live: live(), leading: sharing() && release !== null, connected: close !== null }),
  }
}
