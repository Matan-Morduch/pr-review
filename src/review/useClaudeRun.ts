import { useEffect, useState } from 'react'
import { type ClaudeRun, claudeEventsUrl, type RunEvent } from '../api'

type StreamMessage =
  | { type: 'snapshot'; run: ClaudeRun | null }
  | { type: 'start'; run: ClaudeRun }
  | {
      type: 'event'
      runId: string
      status: ClaudeRun['status']
      result: string | null
      finishedAt?: string | null
      event: RunEvent
    }

const reduce = (run: ClaudeRun | null, message: StreamMessage): ClaudeRun | null => {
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

export const useRunStream = (url: string | null): ClaudeRun | null => {
  const [run, setRun] = useState<ClaudeRun | null>(null)
  useEffect(() => {
    setRun(null)
    if (!url) return
    let source: EventSource | null = null
    const open = () => {
      if (source || document.visibilityState !== 'visible') return
      source = new EventSource(url)
      source.onmessage = (event) => {
        const message = JSON.parse(event.data) as StreamMessage
        setRun((current) => reduce(current, message))
      }
    }
    const close = () => {
      source?.close()
      source = null
    }
    const onVisibility = () => (document.visibilityState === 'visible' ? open() : close())
    open()
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      document.removeEventListener('visibilitychange', onVisibility)
      close()
    }
  }, [url])
  return run
}

export const useClaudeRun = (ref: string | null): ClaudeRun | null => useRunStream(ref ? claudeEventsUrl(ref) : null)
