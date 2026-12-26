import { ask } from '../../lib/ask'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useTopic } from '../../lib/stream/useTopic'
import { topicsOfPath } from '../../lib/topics'
import { type Held, resourceCache, shownFor } from './resourceCache'

export const call = async <T>(path: string, body?: unknown, method = body === undefined ? 'GET' : 'POST'): Promise<T> => {
  const response = await ask(`/api${path}`, body === undefined ? { method } : { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  const payload = (await response.json().catch(() => ({ error: `Server answered ${response.status}` }))) as T & { error?: string }
  if (!response.ok) throw new Error(payload.error ?? `Server answered ${response.status}`)
  return payload
}

export interface Resource<T> {
  data: T | null
  error: string | null
  reload: () => Promise<void>
}

// It loads again when the server says one of its topics changed; `everyMs` counts only without the event stream.
// The last good answer stays on screen while a newer one loads or fails; a remount starts from the shared cache.
export const useResource = <T>(path: string | null, everyMs = 30_000): Resource<T> => {
  const [held, setHeld] = useState<Held<T>>(() => ({ path, data: path === null ? null : resourceCache.read<T>(path, Date.now()), error: null }))
  const asked = useRef(0)
  const reload = useCallback(async () => {
    if (path === null) return
    const mine = (asked.current += 1)
    try {
      const data = await call<T>(path)
      resourceCache.write(path, data, Date.now())
      if (mine === asked.current) setHeld({ path, data, error: null })
    } catch (failure) {
      if (mine === asked.current) setHeld((before) => ({ path, data: before.path === path ? before.data : resourceCache.read<T>(path, Date.now()), error: failure instanceof Error ? failure.message : String(failure) }))
    }
  }, [path])
  useEffect(() => () => void (asked.current += 1), [reload])
  useTopic(path === null ? null : topicsOfPath(path), reload, { downMs: everyMs })
  return { ...shownFor(held, path, resourceCache, Date.now()), reload }
}
