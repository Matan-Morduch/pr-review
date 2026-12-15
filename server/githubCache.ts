import { createHash } from 'node:crypto'

export interface GithubCacheSpec<T> {
  load: (key: string) => Promise<T>
  stamp: (value: T) => string
  look: (keys: string[]) => Promise<Map<string, string>>
  publish: (key: string) => void
  clock?: () => number
  recheckMs: number
  maxUncheckedMs: number
  maxEntries: number
  maxBytes: number
}

export interface Kept<T> {
  value: T
  fetchedAt: number
  checkedAt: number
}

interface Entry<T> extends Kept<T> {
  stamp: string
  // The light answer last reloaded for: when it never matches the stamp, it must not reload on every check.
  seen: string | null
  hash: string
  bytes: number
  askedAt: number | null
}

const RELOADS_AT_ONCE = 2

const inTurns = async <K>(items: readonly K[], atOnce: number, run: (item: K) => Promise<unknown>): Promise<void> => {
  const queue = [...items]
  await Promise.all(
    Array.from({ length: Math.min(atOnce, queue.length) }, async () => {
      for (let item = queue.shift(); item !== undefined; item = queue.shift()) await run(item)
    }),
  )
}

// GitHub answers kept per PR: served at once, checked against a light query, reloaded and announced when they moved.
export const createGithubCache = <T>({ load, stamp, look, publish, clock = Date.now, recheckMs, maxUncheckedMs, maxEntries, maxBytes }: GithubCacheSpec<T>) => {
  const entries = new Map<string, Entry<T>>()
  const loading = new Map<string, Promise<Entry<T>>>()
  let bytes = 0
  let loads = 0

  const drop = (key: string) => {
    const entry = entries.get(key)
    if (!entry) return
    bytes -= entry.bytes
    entries.delete(key)
  }

  const trim = () => {
    for (const key of entries.keys()) {
      if (entries.size <= maxEntries && bytes <= maxBytes) return
      drop(key)
    }
  }

  const put = (key: string, entry: Entry<T>) => {
    drop(key)
    entries.set(key, entry)
    bytes += entry.bytes
    trim()
  }

  const touch = (key: string, entry: Entry<T>) => {
    entries.delete(key)
    entries.set(key, entry)
  }

  const reload = (key: string, seen: string | null = null): Promise<Entry<T>> => {
    const running = loading.get(key)
    if (running) return running
    const startedAt = clock()
    const request = load(key)
      .then((value) => {
        loads += 1
        const json = JSON.stringify(value)
        const before = entries.get(key)
        const entry: Entry<T> = { value, fetchedAt: startedAt, checkedAt: startedAt, stamp: stamp(value), seen, hash: createHash('sha1').update(json).digest('base64'), bytes: json.length, askedAt: before?.askedAt ?? null }
        put(key, entry)
        if (before && before.hash !== entry.hash) publish(key)
        return entry
      })
      .catch((failure: unknown) => {
        drop(key)
        throw failure
      })
      .finally(() => loading.delete(key))
    loading.set(key, request)
    return request
  }

  const check = async (keys: readonly string[]): Promise<void> => {
    const held = keys.filter((key) => entries.has(key))
    if (held.length === 0) return
    const startedAt = clock()
    const now = await look(held)
    const moved = held.filter((key) => {
      const entry = entries.get(key)
      const light = now.get(key)
      if (!entry) return false
      if (light !== undefined && (light === entry.stamp || light === entry.seen)) {
        entry.checkedAt = Math.max(entry.checkedAt, startedAt)
        return false
      }
      return true
    })
    await inTurns(moved, RELOADS_AT_ONCE, (key) => reload(key, now.get(key) ?? null).catch(() => undefined))
  }

  const answer = (entry: Entry<T>): Kept<T> => ({ value: entry.value, fetchedAt: entry.fetchedAt, checkedAt: entry.checkedAt })

  const asked = (key: string, entry: Entry<T>): Kept<T> => {
    entry.askedAt = clock()
    if (entries.get(key) === entry) touch(key, entry)
    return answer(entry)
  }

  return {
    // `kept`: the caller is fine with a recent answer while a check runs behind it. Otherwise GitHub is asked first.
    get: async (key: string, { kept }: { kept: boolean }): Promise<Kept<T>> => {
      const entry = entries.get(key)
      const age = entry ? clock() - entry.checkedAt : Infinity
      if (entry && kept && age <= maxUncheckedMs) {
        if (age >= recheckMs) void check([key]).catch((failure: unknown) => console.error(`[pr-review] could not check ${key} on GitHub`, failure))
        return asked(key, entry)
      }
      if (entry) await check([key]).catch(() => reload(key))
      const fresh = entries.get(key) ?? (await reload(key))
      return asked(key, fresh)
    },
    check,
    warm: (keys: readonly string[], atOnce: number): Promise<void> =>
      inTurns(
        keys.filter((key) => !entries.has(key)),
        atOnce,
        (key) => reload(key).catch(() => undefined),
      ),
    keys: ({ askedWithinMs }: { askedWithinMs?: number } = {}): string[] =>
      [...entries].filter(([, entry]) => askedWithinMs === undefined || (entry.askedAt !== null && clock() - entry.askedAt <= askedWithinMs)).map(([key]) => key),
    stats: () => ({ entries: entries.size, bytes, loads }),
  }
}
