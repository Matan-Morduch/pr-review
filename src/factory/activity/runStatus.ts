import { splitHanded, withoutMarks } from '../../lib/plainRun'
import { lastedFor } from './activityView'

// A CI wait inside one command stays quiet for minutes, so only a long silence counts.
export const STUCK_MS = 15 * 60_000

interface RunTimes {
  state: string
  startedAt: string | null
  finishedAt: string | null
}

export const aliveLine = (now: number, run: RunTimes, lastAt: string | null): { text: string; stuck: boolean } => {
  if (run.state === 'queued' || !run.startedAt) return { text: 'Waiting for its turn', stuck: false }
  const started = Date.parse(run.startedAt)
  if (run.state !== 'running') return { text: `Worked for ${lastedFor(Date.parse(run.finishedAt ?? run.startedAt) - started)}`, stuck: false }
  const quiet = now - Date.parse(lastAt ?? run.startedAt)
  const stuck = quiet >= STUCK_MS
  return { text: `Working for ${lastedFor(now - started)} · ${stuck ? `looks stuck: nothing happened for ${lastedFor(quiet)}` : `last did something ${lastedFor(quiet)} ago`}`, stuck }
}

const lastLine = (text: string): string => withoutMarks(splitHanded(text).text).split('\n').map((line) => line.trim()).findLast((line) => line !== '') ?? ''

export const latestUpdate = (events: readonly { t: string; text: string }[]): string => {
  for (const event of events.toReversed()) if (event.t === 'text' && lastLine(event.text)) return lastLine(event.text)
  return ''
}
