import { type HubPr, STATUS_ACTION } from '../hub/hub'
import type { BuildRow, RowState } from './buildProgress'

export interface StackRow {
  id: string
  title: string
  state: RowState
  pr: HubPr | null
}

export const stackOf = (rows: readonly BuildRow[], prs: readonly HubPr[]): { stack: StackRow[]; others: HubPr[] } => {
  const byNumber = new Map(prs.map((pr) => [pr.number, pr]))
  const stack = rows.map((row) => ({ id: row.slice.id, title: row.slice.title, state: row.state, pr: row.pr ? (byNumber.get(row.pr.number) ?? null) : null }))
  const inStack = new Set(stack.flatMap((row) => (row.pr ? [row.pr.number] : [])))
  return { stack, others: prs.filter((pr) => !inStack.has(pr.number) && pr.state !== 'closed') }
}

const DONE = new Set(['approved', 'queued', 'merged'])

export const reviewNext = (stack: readonly StackRow[]): StackRow | null => stack.find((row) => row.pr !== null && STATUS_ACTION[row.pr.status] !== undefined) ?? null

export const stackSummary = (stack: readonly StackRow[]): string => {
  const prs = stack.flatMap((row) => (row.pr ? [row.pr] : []))
  const parts = [`${prs.length} of ${stack.length} slices have a PR`]
  const approved = prs.filter((pr) => DONE.has(pr.status)).length
  if (approved > 0) parts.push(`${approved} approved or merged`)
  const asks = prs.filter((pr) => pr.status === 'asks' || pr.status === 'claude').length
  if (asks > 0) parts.push(`${asks} with replies for you`)
  const behind = prs.filter((pr) => pr.behindParent).length
  if (behind > 0) parts.push(`${behind} behind ${behind === 1 ? 'its' : 'their'} parent`)
  return parts.join(' · ')
}
