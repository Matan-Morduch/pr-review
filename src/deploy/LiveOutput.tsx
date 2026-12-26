import { useEffect, useRef } from 'react'
import { useResource } from '../factory/shell/api'
import { stripAnsi } from './changelog'
import { type DeployView, sinceText } from './deployState'

interface OutputAnswer {
  running: { kind: 'dry' | 'deploy'; step: string; startedAt: string; output: string } | null
}

// What lifecycle prints, as it prints it; the box follows the end unless you scrolled up to read.
export const LiveOutput = ({ running, machine }: { running: NonNullable<DeployView['running']>; machine: string }) => {
  const live = useResource<OutputAnswer>('/deploy/output', 3000).data?.running
  const box = useRef<HTMLPreElement>(null)
  const text = stripAnsi(live?.output ?? '')
  useEffect(() => {
    const inside = box.current
    if (inside && inside.scrollHeight - inside.scrollTop - inside.clientHeight < 80) inside.scrollTop = inside.scrollHeight
  }, [text])
  return (
    <section className={running.kind === 'deploy' ? 'sf-card sf-deploy-live deploying' : 'sf-card sf-deploy-live'} aria-label="Running now">
      <div className="sf-deploy-result-head">
        <span className="sf-spin" role="img" aria-label="running" />
        <b>{running.kind === 'deploy' ? 'Deploying to production' : running.force ? 'Checking what waits for production, with --force' : 'Checking what waits for production'}</b>
        <span className="sf-muted">
          {live?.step ?? running.step} · on {machine} since {sinceText(running.startedAt, new Date())}
        </span>
      </div>
      <pre ref={box} className="sf-deploy-output" aria-live="polite">
        {text || 'Waiting for the first line…'}
      </pre>
    </section>
  )
}
