import { useEffect, useRef } from 'react'
import { stoppedText, type StoppedUpdate, updateKey } from '../../factory/stackUpdate'
import { call, useResource } from '../../factory/shell/api'

export const useStoppedUpdate = (pr: string): StoppedUpdate | null => {
  const { data } = useResource<{ stopped: StoppedUpdate[] }>(pr ? '/updates' : null, 60_000)
  return data?.stopped.find((stopped) => updateKey(stopped.repo, stopped.number) === pr.toLowerCase()) ?? null
}

export const startUpdateResolve = (pr: string) => call(`/updates/resolve?ref=${encodeURIComponent(pr)}`, {})

// Claude pushed the updated branch: what the page shows is the old one.
export const useReloadAfterUpdate = (run: { id: string; kind: string; status: string } | null, reload: () => void) => {
  const watched = useRef<string | null>(null)
  useEffect(() => {
    if (run?.kind !== 'restack') return
    if (run.status === 'running') watched.current = run.id
    else if (watched.current === run.id) {
      watched.current = null
      reload()
    }
  }, [run?.id, run?.kind, run?.status, reload])
}

export const WhatHappened = ({ stopped, isShown }: { stopped: StoppedUpdate; isShown: boolean }) => (
  <section className="sf pr-update">
    <b>What happened</b>
    <p className="sf-muted">{stoppedText(stopped)}</p>
    {isShown && stopped.excerpt && (
      <pre id="conflict" aria-label="The conflict">
        {stopped.excerpt}
      </pre>
    )}
  </section>
)
