import { useCallback, useState } from 'react'
import { fetchWork, runAsYou, type WorkView } from '../api'
import { ActionButton } from '../components/ActionButton'
import { commandRunOf, type CommandRun, type RunAsYou as Asked } from './runAsYou'
import { useTopic } from '../lib/stream/useTopic'
import { workTopic } from '../lib/topics'
import './runAsYou.css'
import { copyText } from '../lib/copyText'

const POLL_MS = 4000

const resultLine = (run: CommandRun) =>
  run.status === 'running' ? 'Running…' : run.exitCode === 0 ? 'Done. Claude has the output and goes on.' : run.exitCode === null ? 'It did not finish. Claude has what it printed.' : `It failed with exit code ${run.exitCode}. Claude has the output.`

export const RunAsYouPanel = ({ item, asked, machineName, act }: { item: WorkView; asked: Asked; machineName: string; act: (work: () => Promise<WorkView>) => Promise<boolean> }) => {
  const run = item.task ? commandRunOf(item.task) : null
  const [copied, setCopied] = useState(false)
  const running = run?.status === 'running'
  const where = machineName ? ` on ${machineName}` : ''
  const reload = useCallback(() => act(() => fetchWork(item.id)), [item.id, act])
  useTopic(running ? [workTopic(item.id)] : null, reload, { downMs: POLL_MS, first: false })
  const copy = () => {
    void copyText(`cd ${asked.cwd} && ${asked.command}`).then(() => {
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1500)
    })
  }
  return (
    <div className="run-as-you" aria-label="Command for you to run">
      <div className="run-as-you-head">
        <b>Claude may not run this itself</b>
        {asked.why && <span className="muted">{asked.why}</span>}
      </div>
      <pre className="run-as-you-code">
        <span className="muted">{asked.cwd}</span>
        {'\n'}$ {asked.command}
      </pre>
      <div className="run-as-you-actions">
        <ActionButton className="btn btn-primary" disabled={running} onClick={() => act(() => runAsYou(item.id))}>
          {running ? `Running${where}…` : run ? 'Run it again' : `Run it for me${where}`}
        </ActionButton>
        <button className="btn" onClick={copy}>
          {copied ? 'Copied' : 'Copy'}
        </button>
        <span className="muted">Runs as you, in that folder. Claude gets the output and goes on.</span>
      </div>
      {run && run.status !== 'running' && (
        <details className="run-as-you-result" open={run.status === 'failed'}>
          <summary className={run.status === 'failed' ? 'run-as-you-failed' : 'run-as-you-done'}>{resultLine(run)}</summary>
          <pre className="run-as-you-code">{run.output.slice(-4000) || '(no output)'}</pre>
        </details>
      )}
    </div>
  )
}
