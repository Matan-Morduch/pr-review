import { type ActionId, type Level, rowOf } from './autopilot'
import { type AppEvent, undoneTimes } from './events'

export const AUTOPILOT_RUN = 'autopilot.run'
export const AUTOPILOT_BAD = 'autopilot.bad'
export const PROPOSAL_ACCEPTED = 'proposal.accepted'
export const PROPOSAL_DISMISSED = 'proposal.dismissed'

export type BadNews = 'reopened' | 'reverted' | 'failed-check' | 'undone'

export interface RowRecord {
  accepted: number
  dismissed: number
  byItself: number
  bad: Record<BadNews, number>
  canPromote: boolean
  text: string
}

export const PROMOTE_AFTER = 20

const countOf = (count: unknown): number => (typeof count === 'number' && count > 0 ? count : 1)

const badText = (bad: Record<BadNews, number>): string => {
  const parts = [bad.reopened && `${bad.reopened} reopened`, bad.reverted && `${bad.reverted} reverted`, bad['failed-check'] && `${bad['failed-check']} failed on demo`, bad.undone && `${bad.undone} undone by you`].filter(Boolean)
  return parts.length > 0 ? parts.join(', ') : 'none reopened or reverted'
}

// What a row did in this project, read from the event log. Only good runs earn a promotion: at most one in twenty may have gone wrong.
const READS: ReadonlySet<ActionId> = new Set(['investigate', 'check-demo', 'scan', 'run-command', 'rollout-retry'])

export const recordOf = (events: readonly AppEvent[], project: string, action: ActionId, level: Level): RowRecord | null => {
  const undone = undoneTimes([...events])
  let accepted = 0
  let dismissed = 0
  let byItself = 0
  const bad: Record<BadNews, number> = { reopened: 0, reverted: 0, 'failed-check': 0, undone: 0 }
  for (const event of events) {
    if (event.data?.project !== project || event.data.action !== action) continue
    if (event.type === PROPOSAL_ACCEPTED) accepted += countOf(event.data.count)
    if (event.type === PROPOSAL_DISMISSED) dismissed += countOf(event.data.count)
    if (event.type === AUTOPILOT_RUN) byItself += 1
    if (event.type === AUTOPILOT_BAD && typeof event.data.why === 'string' && event.data.why in bad) bad[event.data.why as BadNews] += 1
    if (event.type === 'ticket.moved' && undone.has(event.id)) bad.undone += 1
  }
  const offered = accepted + dismissed
  const runs = accepted + byItself
  if (offered + runs === 0) return null
  const wrong = dismissed + Object.values(bad).reduce((sum, count) => sum + count, 0)
  const canPromote = level === 'ask' && rowOf(action).levels.includes('self') && runs >= PROMOTE_AFTER && wrong * PROMOTE_AFTER <= runs
  const head = [offered > 0 && `${accepted} of ${offered} accepted`, byItself > 0 && `ran ${byItself} ${byItself === 1 ? 'time' : 'times'} by itself`].filter(Boolean).join(', ')
  return { accepted, dismissed, byItself, bad, canPromote, text: READS.has(action) ? head : `${head}, ${badText(bad)}` }
}

const dayOf = (at: number): string => {
  const date = new Date(at)
  return `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`
}

const OWN_RUN = /^rollout:/

// Only what Autopilot started counts: your own reviews must not use up its day.
// Claude reports a resumed session's cost so far, so a run costs the rise since that session's last run.
export const countToday = (events: readonly AppEvent[], now: number): { runs: number; cost: number; costAll: number } => {
  const today = dayOf(now)
  // A session goes on after the run Autopilot started in it: only the next answer of that key is Autopilot's.
  const started = new Map<string, number>()
  const count = { runs: 0, cost: 0, costAll: 0 }
  const spent = new Map<string, number>()
  for (const event of events) {
    const session = typeof event.data?.session === 'string' && event.type === 'run.finished' ? event.data.session : null
    const total = typeof event.data?.cost === 'number' ? event.data.cost : 0
    const before = session ? (spent.get(session) ?? 0) : 0
    if (session && total > before) spent.set(session, total)
    const cost = session && total >= before ? total - before : total
    if (event.type === AUTOPILOT_RUN && typeof event.data?.run === 'string') started.set(event.data.run, (started.get(event.data.run) ?? 0) + 1)
    const key = String(event.data?.key ?? '')
    const waiting = event.type === 'run.finished' ? (started.get(key) ?? 0) : 0
    if (waiting > 0) started.set(key, waiting - 1)
    if (now - Date.parse(event.at) > 25 * 60 * 60 * 1000 || dayOf(Date.parse(event.at)) !== today) continue
    if (event.type === AUTOPILOT_RUN && event.data?.counts !== false) count.runs += 1
    if (event.type !== 'run.finished' || typeof event.data?.cost !== 'number') continue
    count.costAll += cost
    if (waiting > 0 || OWN_RUN.test(key)) count.cost += cost
  }
  return count
}
