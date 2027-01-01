export const CONNECTING_PER_HOST = 4
export const FAILURES_TO_OPEN = 3
export const BREAKER_FIRST_MS = 30_000
export const BREAKER_MAX_MS = 10 * 60_000
const RECONNECT_FIRST_MS = 10_000
const RECONNECT_MAX_MS = 5 * 60_000

export const reconnectDelayMs = (attempt: number): number => Math.min(RECONNECT_FIRST_MS * 2 ** attempt, RECONNECT_MAX_MS)

export interface Attempt {
  connected: (now: number) => void
  failed: (now: number) => void
  cancel: () => void
}

interface HostState {
  connecting: number
  waiting: (() => void)[]
  failures: number
  openUntil: number | null
  cooldown: number
  probing: boolean
}

export interface GateState {
  open: boolean
  retryAt: number | null
  failures: number
}

export const createGate = () => {
  const hosts = new Map<string, HostState>()
  const hostOf = (host: string): HostState => {
    const known = hosts.get(host)
    if (known) return known
    const fresh: HostState = { connecting: 0, waiting: [], failures: 0, openUntil: null, cooldown: BREAKER_FIRST_MS, probing: false }
    hosts.set(host, fresh)
    return fresh
  }
  const next = (state: HostState) => {
    while (state.connecting < CONNECTING_PER_HOST && state.waiting.length > 0) {
      state.connecting += 1
      state.waiting.shift()?.()
    }
  }
  const request = (host: string, now: number, start: () => void): Attempt | null => {
    const state = hostOf(host)
    const probe = state.openUntil !== null
    if (probe && (now < state.openUntil! || state.probing)) return null
    if (probe) state.probing = true
    let done = false
    const finish = (ok: boolean | null, at: number) => {
      if (done) return
      done = true
      state.connecting -= 1
      state.probing = false
      if (ok === null) {
        next(state)
        return
      }
      if (ok) {
        state.failures = 0
        state.openUntil = null
        state.cooldown = BREAKER_FIRST_MS
      } else {
        state.failures += 1
        if (probe) state.cooldown = Math.min(state.cooldown * 2, BREAKER_MAX_MS)
        if (probe || state.failures >= FAILURES_TO_OPEN) state.openUntil = at + state.cooldown
      }
      next(state)
    }
    state.waiting.push(start)
    next(state)
    return { connected: (at) => finish(true, at), failed: (at) => finish(false, at), cancel: () => finish(null, 0) }
  }
  const state = (host: string, now: number): GateState => {
    const known = hostOf(host)
    return { open: known.openUntil !== null && (now < known.openUntil || known.probing), retryAt: known.openUntil, failures: known.failures }
  }
  const counts = () => Object.fromEntries([...hosts].filter(([, entry]) => entry.connecting > 0 || entry.waiting.length > 0).map(([host, entry]) => [host, { connecting: entry.connecting, waiting: entry.waiting.length }]))
  // After a new login the old failures say nothing: the next try may go at once.
  const forgive = () => {
    for (const known of hosts.values()) if (!known.probing) Object.assign(known, { failures: 0, openUntil: null, cooldown: BREAKER_FIRST_MS })
  }
  return { request, state, counts, forgive }
}
