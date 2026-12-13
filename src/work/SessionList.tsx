import type { WorkView } from '../api'
import { timeAgo } from '../lib/time'
import { latestSessions, sessionProblem } from './sessionsView'

export const SessionList = ({ item }: { item: WorkView }) => {
  const sessions = item.sessions ?? []
  if (sessions.length === 0) return <div className="muted">The agents work in their own herdr sessions, on the machines Claude picks by load.</div>
  const failed = latestSessions(sessions).filter((session) => session.error)
  if (failed.length === 0) return null
  return (
    <ul className="wk-sessions">
      {failed.map((session) => (
        <li key={session.name} className="wk-session-failed">
          <strong>{session.name}</strong> could not open on {session.machine}: {sessionProblem(session.error ?? '')} <span className="muted">{timeAgo(session.at)}</span>
        </li>
      ))}
    </ul>
  )
}
