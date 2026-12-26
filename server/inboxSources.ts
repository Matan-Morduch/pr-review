import type { Kept } from './keptReading.ts'

export interface Reading<T> {
  value: T | null
  error: string | null
  since: string | null
}

export interface SourceSpec<T> {
  name: string
  everyMs: number
  load: (before: T | null) => Promise<T>
  firstWaitMs?: number
  waitMs?: number
  // The last answer from before a restart: shown at once, while the first reading runs behind it.
  kept?: Kept<T>
  // The first real reading took the place of the kept one, so a page that shows the old one can ask again.
  replaced?: () => void
}

const FIRST_WAIT_MS = 8_000
const WAIT_MS = 400

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms).unref())

const reasonOf = (error: unknown) => (error instanceof Error ? error.message : String(error)).split('\n')[0].slice(0, 240)

// One slow thing the Inbox reads. It answers with what it knows and refreshes behind it; a failed refresh keeps the last answer and says so.
export const createSource = <T>({ name, everyMs, load, firstWaitMs = FIRST_WAIT_MS, waitMs = WAIT_MS, kept, replaced }: SourceSpec<T>, clock: () => number = Date.now) => {
  let known: T | null = null
  let error: string | null = null
  let since: string | null = null
  let triedAt = -Infinity
  let loading: Promise<void> | null = null
  let before: Promise<void> | null = null
  let isKept = false
  const readKept = () =>
    (before ??= (kept?.read() ?? Promise.resolve(null)).then(
      (value) => {
        if (known !== null || value === null) return
        known = value
        isKept = true
      },
      () => undefined,
    ))
  const refresh = () =>
    (loading ??= Promise.resolve()
      .then(() => {
        triedAt = clock()
        return load(known)
      })
      .then(
        (value) => {
          known = value
          error = null
          since = null
          void kept?.save(value)
          if (isKept) replaced?.()
          isKept = false
        },
        (failure: unknown) => {
          error = reasonOf(failure)
          since ??= new Date(clock()).toISOString()
          console.error(`[pr-review] the Inbox could not read ${name}`, failure)
        },
      )
      .finally(() => {
        loading = null
      }))
  return {
    name,
    // What "Try again" waits for: a real new reading, not the one from a moment ago.
    again: async (): Promise<void> => {
      await loading
      await Promise.race([refresh(), sleep(firstWaitMs)])
    },
    peek: (): T | null => known,
    read: async (): Promise<Reading<T> & { loading: boolean }> => {
      if (known === null) await readKept()
      const running = loading ?? (clock() - triedAt >= everyMs ? refresh() : null)
      if (running && !isKept) await Promise.race([running, sleep(known === null ? firstWaitMs : waitMs)])
      return { value: known, error, since, loading: known === null && error === null }
    },
  }
}
