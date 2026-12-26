import path from 'node:path'
import { DATA_DIR, readJson, writeJson } from './store.ts'

export interface Kept<T> {
  read: () => Promise<T | null>
  save: (value: T) => Promise<void>
}

interface Stored<T> {
  at: number
  shape: string
  value: T
}

const SAVE_EVERY_MS = 4 * 60_000

// What was read last, for the first pages after a restart. `shape` is what was asked for: when that changed, the old answer is not used.
export const keptIn = <T>(name: string, { shape, forMs, saveEveryMs = SAVE_EVERY_MS }: { shape: string; forMs: number; saveEveryMs?: number }, clock: () => number = Date.now): Kept<T> => {
  const file = path.join(DATA_DIR, `${name}.json`)
  let savedAt = -Infinity
  return {
    read: async () => {
      const stored = (await readJson(file).catch(() => null)) as Partial<Stored<T>> | null
      return stored?.shape === shape && typeof stored.at === 'number' && clock() - stored.at < forMs ? (stored.value ?? null) : null
    },
    save: async (value) => {
      if (clock() - savedAt < saveEveryMs) return
      savedAt = clock()
      await writeJson(file, { at: savedAt, shape, value } satisfies Stored<T>).catch((error: unknown) => console.error(`[pr-review] ${name} could not be kept for the next start`, error))
    },
  }
}
