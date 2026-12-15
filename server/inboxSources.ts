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
}

const FIRST_WAIT_MS = 8_000
const WAIT_MS = 400

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms).unref())

const reasonOf = (error: unknown) => (error instanceof Error ? error.message : String(error)).split('\n')[0].slice(0, 240)

// One slow thing the Inbox reads. It answers with what it knows and refreshes behind it; a failed refresh keeps the last answer and says so.
export const createSource = <T>({ name, everyMs, load, firstWaitMs = FIRST_WAIT_MS, waitMs = WAIT_MS }: SourceSpec<T>, clock: () => number = Date.now) => {
  let known: T | null = null
  let error: string | null = null
  let since: string | null = null
  let triedAt = -Infinity
  let loading: Promise<void> | null = null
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
      const running = loading ?? (clock() - triedAt >= everyMs ? refresh() : null)
      if (running) await Promise.race([running, sleep(known === null ? firstWaitMs : waitMs)])
      return { value: known, error, since, loading: known === null && error === null }
    },
  }
}
