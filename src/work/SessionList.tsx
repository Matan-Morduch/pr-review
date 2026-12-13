import type { WorkView } from '../api'
import { timeAgo } from '../lib/time'

export const SessionList = ({ item }: { item: WorkView }) => {
  const sessions = item.sessions ?? []
  if (sessions.length === 0) return <div className="muted">The agents work in their own herdr sessions, on the machines Claude picks by load.</div>
  return (
    <ul className="wk-sessions">
      {sessions.map((session) => (
        <li key={`${session.name}-${session.at}`} className={session.error ? 'wk-session-failed' : undefined}>
          <strong>{session.name}</strong> {session.error ? <>could not open: {session.error}</> : <>on {session.machine} · {session.branch}{session.moved ? ` · moved there: ${session.moved}` : ''}</>} <span className="muted">{timeAgo(session.at)}</span>
        </li>
      ))}
    </ul>
  )
}
