import type { Audit, WorkItem } from './work'
import { checkPurpose } from './auditWords.ts'
import { ownerName } from '../lib/owner'

type Audited = Pick<WorkItem, 'audits'>

export const openAudits = ({ audits }: Audited): Audit[] => audits.filter((audit) => audit.status !== 'pass' && !audit.answer)

export const buildBlock = (item: Audited): string | null => {
  const open = openAudits(item)
  if (open.length === 0) return null
  return `${open.length === 1 ? 'A check before building waits for you' : `${open.length} checks before building wait for you`}: ${open.map((audit) => checkPurpose(audit.name)).join(', ')}. Answer ${open.length === 1 ? 'it' : 'them'} before the build starts.`
}

const MAX_ANSWER = 2000

export const answerAudit = <T extends Audited>(item: T, raw: unknown): T => {
  const given = raw as { name?: unknown; text?: unknown } | null
  if (typeof given !== 'object' || given === null || typeof given.name !== 'string' || typeof given.text !== 'string') return item
  const { name } = given
  const answer = given.text.trim().slice(0, MAX_ANSWER)
  return { ...item, audits: item.audits.map((audit) => (audit.name === name && audit.status !== 'pass' ? { ...audit, answer: answer || undefined } : audit)) }
}

export const withSplitAudits = (audits: readonly Audit[], fresh: readonly Audit[]): Audit[] => {
  if (fresh.length === 0) return [...audits]
  const kept = audits.filter((audit) => audit.status === 'pass' && audit.from !== 'split' && !fresh.some((next) => next.name === audit.name))
  return [...kept, ...fresh.map((audit) => ({ ...audit, from: 'split' as const }))]
}

export const auditAnswersText = ({ audits }: Audited): string => {
  const answered = audits.filter((audit) => audit.status !== 'pass' && audit.answer)
  return answered.length === 0 ? '' : [`${ownerName()} answered the open audits. Follow these answers in the build, and write them into plan.md or tasks.md where they belong:`, ...answered.map((audit) => `- ${audit.name}${audit.note ? ` (${audit.note})` : ''}: ${audit.answer}`)].join('\n')
}
