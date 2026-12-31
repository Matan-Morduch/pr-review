import { useState } from 'react'
import { readText, saveText } from '../../work/localText'
import { Caret } from '../ui/Caret'
import { ContinueHere } from '../session/ContinueHere'
import { Btn, Mark, type Tone } from '../ui/kit'
import { openRun } from './openRun'
import { usePlaces } from '../usePlaces'
import { type SessionRow, sessionLine, sessionsSummary } from './machineSessions'
import { useNow } from './parts'
import './machineSessions.css'

// Which machines show their sessions, kept in this browser.
const OPEN_KEY = 'pr-review.machine-sessions-open'

export const useSessionsOpen = (machine: string): [boolean, () => void] => {
  const [open, setOpen] = useState(() => readText(window.localStorage, OPEN_KEY, machine) === 'open')
  return [
    open,
    () => {
      saveText(window.localStorage, OPEN_KEY, machine, open ? '' : 'open')
      setOpen(!open)
    },
  ]
}

const listId = (machine: string) => `machine-sessions-${machine.replace(/[^A-Za-z0-9_-]/g, '-')}`

export const SessionsToggle = ({ machine, name, rows, open, onToggle }: { machine: string; name: string; rows: readonly SessionRow[]; open: boolean; onToggle: () => void }) => (
  <button type="button" className="ms-toggle" aria-expanded={open} aria-controls={listId(machine)} aria-label={`${open ? 'Hide' : 'Show'} the Claude conversations on ${name}`} title={sessionsSummary(rows)} onClick={onToggle} data-repeat>
    <Caret open={open} />
  </button>
)

const STATE_TONE: Record<SessionRow['state'], Tone> = { running: 'moving', idle: 'waiting', unknown: 'waiting' }
const STATE_WORDS: Record<SessionRow['state'], string> = { running: 'running', idle: 'idle', unknown: 'not known what it does' }

export const MachineSessions = ({ machine, name, rows }: { machine: string; name: string; rows: readonly SessionRow[] }) => {
  const now = useNow()
  const places = usePlaces()
  return (
    <li className="ms-sessions" id={listId(machine)}>
      <ul aria-label={`Claude conversations on ${name}`}>
        {rows.map((row) => {
          const line = sessionLine(row, now, (ticket) => places.nameOf(ticket))
          const body = (
            <>
              <Mark tone={STATE_TONE[row.state]} words={STATE_WORDS[row.state]} />
              <span className="ms-text">
                <span className="ms-title">
                  {line.title}
                  {line.outside && line.title !== 'Not started by this app' && <span className="ms-tag">not started by this app</span>}
                </span>
                {line.name && <span className="ms-name">{line.name}</span>}
                <span className="ms-detail">{line.detail}</span>
              </span>
            </>
          )
          return (
            <li key={row.pid} className="ms-item">
              {line.href ? (
                <a className="ms-session" href={line.href}>
                  {body}
                </a>
              ) : (
                <div className="ms-session ms-outside">{body}</div>
              )}
              {row.sheet && (
                <Btn look="ghost" className="ms-copy" onClick={() => openRun(row.sheet ?? '')}>
                  Read and write
                </Btn>
              )}
              {line.own && <ContinueHere className="ghost ms-copy" of={{ machine, ...line.own, title: row.name ?? '' }} />}
            </li>
          )
        })}
      </ul>
    </li>
  )
}
