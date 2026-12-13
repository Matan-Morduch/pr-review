import { actingAs } from './actor.ts'
import { bump } from './topics.ts'

export type TimerSafety = 'harmless' | 'outward'
export type AppMode = 'test' | 'sandbox' | 'live'

const WORTH_TELLING_MS = 60_000

export interface TimerSpec {
  name: string
  label: string
  everyMs: number
  safety: TimerSafety
  run: () => unknown
}

export interface TimerState {
  name: string
  label: string
  everyMs: number
  running: boolean
  startedAt: string | null
  lastAt: string | null
  nextAt: string | null
  // When the oldest tick that has not finished yet began.
  busySince: string | null
  error: string | null
}

interface Entry {
  spec: TimerSpec
  handle: ReturnType<typeof setInterval> | null
  startedAt: number | null
  lastAt: number | null
  error: string | null
  open: Set<{ at: number }>
}

type Env = Record<string, string | undefined>

export const appMode = (env: Env): AppMode => {
  if (env.VITEST) return 'test'
  return env.PR_REVIEW_SANDBOX || env.PR_REVIEW_DATA_DIR ? 'sandbox' : 'live'
}

export const mayRun = (safety: TimerSafety, mode: AppMode, env: Env): boolean => {
  if (mode === 'test' || env.PR_REVIEW_TIMERS === 'off') return false
  return mode === 'live' || safety === 'harmless'
}

export const createTimers = (env: Env, clock: () => number = Date.now) => {
  const entries = new Map<string, Entry>()

  const tick = async (entry: Entry): Promise<void> => {
    entry.lastAt = clock()
    const before = entry.error
    const going = { at: entry.lastAt }
    entry.open.add(going)
    try {
      await actingAs('app', () => entry.spec.run())
      entry.error = null
    } catch (error) {
      entry.error = (error instanceof Error ? error.message : String(error)).slice(0, 240)
      console.error(`[pr-review] timer ${entry.spec.name} failed`, error)
    } finally {
      entry.open.delete(going)
    }
    if (entry.error !== before || entry.spec.everyMs >= WORTH_TELLING_MS) bump('timers')
  }

  const stop = (entry: Entry) => {
    if (entry.handle) clearInterval(entry.handle)
    entry.handle = null
    entry.startedAt = null
  }

  return {
    register: (spec: TimerSpec): void => {
      const before = entries.get(spec.name)
      const wasRunning = before?.handle != null
      if (before) stop(before)
      const entry: Entry = { spec, handle: null, startedAt: null, lastAt: before?.lastAt ?? null, error: null, open: new Set() }
      entries.set(spec.name, entry)
      if (wasRunning) start(entry)
    },
    startAll: (): void => {
      for (const entry of entries.values()) start(entry)
    },
    stopAll: (): void => {
      for (const entry of entries.values()) stop(entry)
    },
    runOnce: async (name: string): Promise<boolean> => {
      const entry = entries.get(name)
      if (!entry) return false
      await tick(entry)
      return true
    },
    // For the sandbox: the timer looks as if it stopped ticking, so the pages that warn about it can be tried.
    stall: (name: string, ticks: number): boolean => {
      const entry = entries.get(name)
      if (!entry) return false
      stop(entry)
      entry.startedAt = entry.lastAt = clock() - Math.ceil((ticks + 0.2) * entry.spec.everyMs)
      entry.handle = setInterval(() => undefined, 24 * 60 * 60_000)
      entry.handle.unref()
      return true
    },
    states: (): TimerState[] =>
      [...entries.values()].map(({ spec, handle, startedAt, lastAt, error, open }) => {
        const from = Math.max(startedAt ?? 0, lastAt ?? 0)
        return {
          name: spec.name,
          label: spec.label,
          everyMs: spec.everyMs,
          running: handle !== null,
          startedAt: startedAt === null ? null : new Date(startedAt).toISOString(),
          lastAt: lastAt === null ? null : new Date(lastAt).toISOString(),
          nextAt: handle === null ? null : new Date(from + spec.everyMs).toISOString(),
          busySince: open.size === 0 ? null : new Date(Math.min(...[...open].map((going) => going.at))).toISOString(),
          error,
        }
      }),
  }

  function start(entry: Entry) {
    stop(entry)
    if (!mayRun(entry.spec.safety, appMode(env), env)) return
    entry.startedAt = clock()
    entry.handle = setInterval(() => void tick(entry), entry.spec.everyMs)
    entry.handle.unref()
  }
}

const holder = globalThis as { prReviewTimers?: ReturnType<typeof createTimers> }
const timers = (holder.prReviewTimers ??= createTimers(process.env))

export const registerTimer = timers.register
export const startTimers = timers.startAll
export const stopTimers = timers.stopAll
export const runTimerOnce = timers.runOnce
export const stallTimer = timers.stall
export const timerStates = timers.states
