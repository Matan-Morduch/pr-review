import type { OpenedSession } from './sessions.ts'
import type { WorkKind } from './work.ts'

const KIND_WORD: Record<WorkKind, string> = { ticket: 'Ticket', idea: 'Idea', alert: 'Alert', task: 'Task' }
const SESSION_LINE = /^\s*\[session\]\s*(\{.*\})\s*$/
const BARE_SESSION_MARK = /^\s*\[session\]\s*$/
const HERDR_JSON = /\{"error":\{.*\}$/
const HERDR_TIMEOUT = /^spawnSync \S*herdr ETIMEDOUT$/

export const kindWord = (kind: WorkKind, slices: number) => (kind === 'ticket' && slices > 0 ? 'Project' : KIND_WORD[kind])

export const latestSessions = <T extends Pick<OpenedSession, 'name'>>(sessions: readonly T[]): T[] => {
  const latest = new Map<string, T>()
  for (const session of sessions) {
    latest.delete(session.name)
    latest.set(session.name, session)
  }
  const firstSeen = [...new Set(sessions.map((session) => session.name))]
  return firstSeen.map((name) => latest.get(name) as T)
}

const herdrMessage = (json: string) => {
  try {
    const message = (JSON.parse(json) as { error?: { message?: unknown } }).error?.message
    return typeof message === 'string' ? message : null
  } catch {
    return null
  }
}

export const sessionProblem = (error: string) => {
  if (HERDR_TIMEOUT.test(error.trim())) return 'herdr did not answer in time'
  const json = error.match(HERDR_JSON)?.[0]
  const message = json ? herdrMessage(json) : null
  return message === null ? error : `${error.slice(0, error.length - (json?.length ?? 0))}${message}`
}

const sessionSummary = (json: string) => {
  try {
    const { name, machine, branch, base } = JSON.parse(json) as Record<string, unknown>
    if (typeof name !== 'string' || typeof machine !== 'string' || typeof branch !== 'string') return null
    return `→ Opens session **${name}** on ${machine}: branch \`${branch}\`${typeof base === 'string' && base ? ` from \`${base}\`` : ''}`
  } catch {
    return null
  }
}

export const readableSessionLines = (text: string) =>
  text
    .split('\n')
    .filter((line) => !BARE_SESSION_MARK.test(line))
    .map((line) => {
      const json = line.match(SESSION_LINE)?.[1]
      return (json && sessionSummary(json)) ?? sessionProblem(line)
    })
    .join('\n')
