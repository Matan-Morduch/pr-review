import { useEffect, useState } from 'react'
import { runStreamOpened } from '../lib/stream/openRuns'
import { type ClaudeRun, claudeEventsUrl, type QueuedClaudeRun, type RunEvent } from '../api'

type StreamMessage =
  | { type: 'snapshot'; run: ClaudeRun | null; queued?: QueuedClaudeRun | null }
  | { type: 'queued'; queued: QueuedClaudeRun | null }
  | { type: 'start'; run: ClaudeRun }
  | {
      type: 'event'
      runId: string
      status: ClaudeRun['status']
      result: string | null
      finishedAt?: string | null
      event: RunEvent
    }

interface StreamState {
  run: ClaudeRun | null
  queued: QueuedClaudeRun | null
}

const EMPTY: StreamState = { run: null, queued: null }

const reduceStream = (state: StreamState, message: StreamMessage): StreamState => {
  if (message.type === 'queued') return { ...state, queued: message.queued }
  if (message.type === 'snapshot') return { run: message.run, queued: 'queued' in message ? (message.queued ?? null) : state.queued }
  return { ...state, run: reduce(state.run, message) }
}

const reduce = (run: ClaudeRun | null, message: StreamMessage): ClaudeRun | null => {
  if (message.type === 'queued') return run
  if (message.type !== 'event') return message.run
  if (!run || run.id !== message.runId || run.events.some((event) => event.seq === message.event.seq)) return run
  return {
    ...run,
    status: message.status,
    result: message.result,
    finishedAt: message.finishedAt ?? run.finishedAt,
    events: [...run.events, message.event],
  }
}

const useStream = (url: string | null): StreamState => {
  const [state, setState] = useState<StreamState>(EMPTY)
  useEffect(() => {
    setState(EMPTY)
    if (!url) return
    let source: EventSource | null = null
    let closed = () => {}
    const open = () => {
      if (source || document.visibilityState !== 'visible') return
      source = new EventSource(url)
      closed = runStreamOpened()
      source.onmessage = (event) => {
        const message = JSON.parse(event.data) as StreamMessage
        setState((current) => reduceStream(current, message))
      }
    }
    const close = () => {
      source?.close()
      source = null
      closed()
    }
    const onVisibility = () => (document.visibilityState === 'visible' ? open() : close())
    open()
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      document.removeEventListener('visibilitychange', onVisibility)
      close()
    }
  }, [url])
  return state
}

export const useRunStream = (url: string | null): ClaudeRun | null => useStream(url).run

export const useClaudeRun = (ref: string | null): ClaudeRun | null => useRunStream(ref ? claudeEventsUrl(ref) : null)

export const useClaudeRunAndQueue = (ref: string | null): StreamState => useStream(ref ? claudeEventsUrl(ref) : null)
