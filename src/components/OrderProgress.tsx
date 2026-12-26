import type { ClaudeRun } from '../api'
import { formatDuration, useElapsed } from '../lib/duration'
import { orderModeOf } from '../review/orderCheck'

interface Props {
  run: ClaudeRun
  expectedMs: number
  hasHistory: boolean
}

const ALMOST_DONE = 0.95

export const OrderProgress = ({ run, expectedMs, hasHistory }: Props) => {
  const elapsed = useElapsed(run.startedAt)
  const share = Math.min(ALMOST_DONE, elapsed / expectedMs)
  const tools = run.events.filter((event) => event.t === 'tool')
  const overdue = elapsed > expectedMs
  const mode = orderModeOf(run.id)
  const problems = mode?.kind === 'repair' ? mode.findings.length : 0
  return (
    <div className="order-progress">
      <div className="order-progress-head">
        <span className="spinner" />
        <strong>{mode?.kind === 'repair' ? 'Claude is fixing the steps' : mode?.kind === 'place' ? 'Claude is placing the new lines' : 'Claude is preparing the review'}</strong>
        <span className="file-spacer" />
        <span className="order-timer">{formatDuration(elapsed)}</span>
      </div>
      <div className="bar order-bar">
        <div style={{ width: `${share * 100}%` }} />
      </div>
      {mode?.kind === 'repair' && (
        <div className="order-progress-why">
          The app found {problems} problem{problems === 1 ? '' : 's'} in the first steps, and Claude fixes {problems === 1 ? 'it' : 'them'}. You can go on reviewing: what you viewed and wrote stays. Some steps can move.
        </div>
      )}
      <div className="muted order-progress-note">
        {overdue ? 'Taking longer than usual' : `About ${formatDuration(expectedMs - elapsed)} left`} ·{' '}
        {hasHistory ? `usually ${formatDuration(expectedMs)}` : `first time, maybe ${formatDuration(expectedMs)}`} · {tools.length}{' '}
        action{tools.length === 1 ? '' : 's'} so far
      </div>
    </div>
  )
}
