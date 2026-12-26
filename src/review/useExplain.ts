import { useCallback, useEffect, useState } from 'react'
import { type ClaudeRun, type ExplainView, explainEventsUrl, fetchExplain, type PrData, runExplain, stopExplain } from '../api'
import { formatPrRef } from '../lib/prRef'
import { useRunStream } from './useClaudeRun'
import { plainFailure } from '../lib/gitWords'
import type { WalkthroughKind } from './walkthroughKind'

const AWAITED_KEY = 'pr-review.explain-awaited'

const readAwaited = (): string[] => {
  try {
    const stored: unknown = JSON.parse(window.localStorage.getItem(AWAITED_KEY) ?? '[]')
    return Array.isArray(stored) ? stored.filter((entry): entry is string => typeof entry === 'string') : []
  } catch {
    return []
  }
}

const writeAwaited = (refs: string[]) => {
  try {
    window.localStorage.setItem(AWAITED_KEY, JSON.stringify(refs))
  } catch {
    return
  }
}

export type ExplainNews = 'ready' | 'failed' | null

export const explainNews = (state: { awaited: boolean; running: boolean; known: boolean; hasPage: boolean; failed: boolean }): ExplainNews => {
  if (!state.awaited || !state.known || state.running) return null
  if (state.failed) return 'failed'
  return state.hasPage ? 'ready' : null
}

export interface Explain {
  ref: string | null
  view: ExplainView | null
  run: ClaudeRun | null
  running: boolean
  starting: boolean
  error: string | null
  failure: string | null
  news: ExplainNews
  generate: (worktreePath: () => Promise<string>, install?: boolean) => Promise<void>
  stop: () => void
}

export const useExplain = (data: PrData | null, watching: boolean, kind: WalkthroughKind): Explain => {
  const ref = data ? formatPrRef(data.ref) : null
  const [view, setView] = useState<ExplainView | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [starting, setStarting] = useState(false)
  const [awaited, setAwaited] = useState<string[]>(readAwaited)
  const run = useRunStream(ref && (watching || view?.running === true) ? explainEventsUrl(ref, kind) : null)
  const running = run?.status === 'running' || (run === null && view?.running === true)
  const runState = run ? `${run.id}:${run.status}` : null

  const act = useCallback(async (work: () => Promise<ExplainView>) => {
    try {
      setView(await work())
      setError(null)
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure))
    }
  }, [])

  const setWaiting = useCallback((target: string, waiting: boolean) => {
    setAwaited(() => {
      const others = readAwaited().filter((entry) => entry !== target)
      const next = waiting ? [...others, target] : others
      writeAwaited(next)
      return next
    })
  }, [])

  useEffect(() => {
    setView(null)
    setError(null)
    if (ref) void act(() => fetchExplain(ref, kind))
  }, [ref, kind, act])

  useEffect(() => {
    if (!ref || !runState || runState.endsWith(':running')) return
    const timers = [0, 2500, 6000].map((delay) => window.setTimeout(() => void act(() => fetchExplain(ref, kind)), delay))
    return () => timers.forEach((timer) => window.clearTimeout(timer))
  }, [runState, ref, kind, act])

  // The page from the code keeps the name it always had, so what was awaited before is still awaited.
  const waitsAs = ref !== null && kind === 'tests' ? `${ref} tests` : ref
  const isAwaited = waitsAs !== null && awaited.includes(waitsAs)
  const known = view !== null

  useEffect(() => {
    if (waitsAs && running && !isAwaited) setWaiting(waitsAs, true)
  }, [waitsAs, running, isAwaited, setWaiting])

  useEffect(() => {
    if (waitsAs && watching && isAwaited && known && !running) setWaiting(waitsAs, false)
  }, [waitsAs, watching, isAwaited, known, running, setWaiting])

  const failure = !running ? (view?.failure ?? (run?.status === 'error' ? run.result : null)) : null

  const generate = async (worktreePath: () => Promise<string>, install = false) => {
    if (!ref || !data) return
    setStarting(true)
    setError(null)
    try {
      const worktree = await worktreePath()
      const started = await runExplain(ref, kind, { worktree, headSha: data.pr.headSha, baseRef: data.pr.baseRef, title: data.pr.title, install })
      setView(started)
    } catch (problem) {
      setError(plainFailure(problem instanceof Error ? problem.message : String(problem)))
    } finally {
      setStarting(false)
    }
  }

  const stop = () => {
    if (!ref || !waitsAs) return
    setWaiting(waitsAs, false)
    void act(() => stopExplain(ref, kind))
  }

  return {
    ref,
    view,
    run,
    running,
    starting,
    error,
    failure,
    news: watching ? null : explainNews({ awaited: isAwaited, running, known, hasPage: view?.page != null, failed: failure !== null }),
    generate,
    stop,
  }
}
