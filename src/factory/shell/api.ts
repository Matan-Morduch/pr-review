import { useCallback, useEffect, useRef, useState } from 'react'

export const call = async <T>(path: string, body?: unknown, method = body === undefined ? 'GET' : 'POST'): Promise<T> => {
  const response = await fetch(`/api${path}`, body === undefined ? { method } : { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  const payload = (await response.json().catch(() => ({ error: `Server answered ${response.status}` }))) as T & { error?: string }
  if (!response.ok) throw new Error(payload.error ?? `Server answered ${response.status}`)
  return payload
}

export interface Resource<T> {
  data: T | null
  error: string | null
  reload: () => Promise<void>
}

// The last good answer stays on screen while a newer one loads or fails.
export const useResource = <T>(path: string | null, everyMs = 30_000): Resource<T> => {
  const [state, setState] = useState<{ path: string | null; data: T | null; error: string | null }>({ path, data: null, error: null })
  const asked = useRef(0)
  const reload = useCallback(async () => {
    if (path === null) return
    const mine = (asked.current += 1)
    try {
      const data = await call<T>(path)
      if (mine === asked.current) setState({ path, data, error: null })
    } catch (failure) {
      if (mine === asked.current) setState((before) => ({ path, data: before.path === path ? before.data : null, error: failure instanceof Error ? failure.message : String(failure) }))
    }
  }, [path])
  useEffect(() => {
    void reload()
    const refresh = () => document.visibilityState === 'visible' && void reload()
    const timer = window.setInterval(refresh, everyMs)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      asked.current += 1
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [reload, everyMs])
  return { data: state.path === path ? state.data : null, error: state.path === path ? state.error : null, reload }
}
