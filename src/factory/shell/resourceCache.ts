interface Entry {
  data: unknown
  at: number
}

export interface ResourceCache {
  read: <T>(path: string, now: number) => T | null
  write: (path: string, data: unknown, now: number) => void
  size: () => number
}

export const createResourceCache = ({ max, maxAgeMs }: { max: number; maxAgeMs: number }): ResourceCache => {
  const entries = new Map<string, Entry>()
  return {
    read: <T>(path: string, now: number): T | null => {
      const entry = entries.get(path)
      if (!entry) return null
      entries.delete(path)
      if (now - entry.at > maxAgeMs) return null
      entries.set(path, entry)
      return entry.data as T
    },
    write: (path, data, now) => {
      entries.delete(path)
      entries.set(path, { data, at: now })
      for (const oldest of entries.keys()) {
        if (entries.size <= max) break
        entries.delete(oldest)
      }
    },
    size: () => entries.size,
  }
}

export const resourceCache = createResourceCache({ max: 150, maxAgeMs: 15 * 60_000 })

export interface Held<T> {
  path: string | null
  data: T | null
  error: string | null
}

export const shownFor = <T>(held: Held<T>, path: string | null, cache: ResourceCache, now: number): { data: T | null; error: string | null } => {
  if (path === null) return { data: null, error: null }
  if (held.path === path) return { data: held.data, error: held.error }
  return { data: cache.read<T>(path, now), error: null }
}
