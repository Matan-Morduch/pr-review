import type { ActionId } from './autopilot'
import type { Candidate, Doing } from './autopilotWork'

export type ProposalState = 'open' | 'later' | 'accepted' | 'dismissed' | 'gone'

export interface Proposal {
  id: string
  key: string
  action: ActionId
  project: string
  subject: string
  title: string
  why: string
  doing: Doing
  at: string
  state: ProposalState
  until?: string
  settledAt?: string
}

const KEEP_SETTLED = 500

const isSettled = (state: ProposalState) => state === 'accepted' || state === 'dismissed'

export const isWaiting = (proposal: Pick<Proposal, 'state' | 'until'>, now: string): boolean => proposal.state === 'open' || (proposal.state === 'later' && (proposal.until ?? '') <= now)

export const reconcileProposals = (before: readonly Proposal[], project: string, wanted: readonly Candidate[], now: string, newId: () => string): { proposals: Proposal[]; opened: Proposal[]; gone: Proposal[] } => {
  const byKey = new Map(wanted.map((candidate) => [candidate.key, candidate]))
  const opened: Proposal[] = []
  const gone: Proposal[] = []
  const kept = before.map((proposal): Proposal => {
    if (proposal.project !== project || isSettled(proposal.state)) return proposal
    const candidate = byKey.get(proposal.key)
    if (!candidate) {
      if (proposal.state === 'gone') return proposal
      const left: Proposal = { ...proposal, state: 'gone', settledAt: now }
      gone.push(left)
      return left
    }
    const { title, why, doing } = candidate
    if (proposal.state === 'gone') {
      const again: Proposal = { ...proposal, title, why, doing, state: 'open', at: now, settledAt: undefined }
      opened.push(again)
      return again
    }
    return { ...proposal, title, why, doing, ...(proposal.state === 'later' && isWaiting(proposal, now) ? { state: 'open' as const, until: undefined } : {}) }
  })
  const known = new Set(before.filter((proposal) => proposal.project === project).map((proposal) => proposal.key))
  for (const { key, action, subject, title, why, doing } of wanted) {
    if (known.has(key)) continue
    known.add(key)
    const fresh: Proposal = { id: newId(), key, action, project, subject, title, why, doing, at: now, state: 'open' }
    opened.push(fresh)
    kept.push(fresh)
  }
  const old = new Set(kept.filter((proposal) => proposal.state !== 'open' && proposal.state !== 'later').slice(0, -KEEP_SETTLED))
  return { proposals: kept.filter((proposal) => !old.has(proposal)), opened, gone }
}

export interface ProposalCard {
  id: string
  project: string
  action: ActionId
  title: string
  why: string
  at: string
  subjects: string[]
  options: { label: string; ids: string[] }[]
  rows: { id: string; title: string; why: string }[]
}

const MANY: Partial<Record<ActionId, (count: number) => string>> = {
  investigate: (count) => `Look into ${count} bugs`,
  'check-demo': (count) => `Check ${count} fixes on demo`,
  fix: (count) => `Open ${count} draft PRs with a fix`,
  ticket: (count) => `Create ${count} tickets`,
  handover: (count) => `Hand ${count} bugs over`,
  move: (count) => `Move ${count} tickets`,
  'ticket-fix': (count) => `Open ${count} draft PRs with a fix`,
  'next-slices': (count) => `Start the next part of ${count} plans`,
}

const ONE: Partial<Record<ActionId, string>> = { investigate: 'Look into it', 'check-demo': 'Check on demo', 'feature-check': 'Check on demo', fix: 'Open the draft PR', ticket: 'Create the ticket', handover: 'Hand over', move: 'Move it', 'ticket-fix': 'Open the draft PR', 'next-slices': 'Start' }

const kindOf = ({ doing }: Proposal) => (doing.type === 'job' ? doing.request.kind : doing.type)
const isRevert = (proposal: Proposal) => kindOf(proposal) === 'revert'
const FAILED = 'check-failed:'
const isAfterFailedCheck = (proposal: Proposal) => isRevert(proposal) || /^Fix again\b/.test(proposal.title)

export const isFailedCheck = (card: { id: string }): boolean => card.id.startsWith(FAILED)

// What one click can answer: the same action in one project is one card, and a failed check is a card of its own with both ways out.
export const proposalCards = (proposals: readonly Proposal[], now: string): ProposalCard[] => {
  const groups = new Map<string, Proposal[]>()
  for (const proposal of proposals) {
    if (!isWaiting(proposal, now)) continue
    const id = isAfterFailedCheck(proposal) ? `${FAILED}${proposal.project}:${proposal.subject}` : `${proposal.action}:${kindOf(proposal)}:${proposal.project}`
    groups.set(id, [...(groups.get(id) ?? []), proposal])
  }
  return [...groups].map(([id, group]) => {
    const [first] = group
    const ids = group.map((proposal) => proposal.id)
    const card = {
      id,
      project: first.project,
      action: first.action,
      title: first.title,
      why: first.why,
      at: group.map((proposal) => proposal.at).sort()[0],
      subjects: [...new Set(group.map((proposal) => proposal.subject))],
      rows: group.map(({ id: row, title, why }) => ({ id: row, title, why })),
    }
    if (id.startsWith(FAILED)) {
      const inOrder = [...group].sort((left, right) => Number(isRevert(left)) - Number(isRevert(right)))
      return { ...card, title: `${first.subject}: the check on demo failed`, options: inOrder.map((proposal) => ({ label: proposal.title, ids: [proposal.id] })) }
    }
    if (group.length === 1) return { ...card, options: [{ label: ONE[first.action] ?? 'Yes', ids }] }
    const title = MANY[first.action]?.(group.length) ?? `${group.length} proposals`
    return { ...card, title, why: card.subjects.join(', '), options: [{ label: title, ids }] }
  })
}

export interface ActsDone {
  [key: string]: { at: string; text: string }
}
const KEEP_ACTS = 300
export const withAct = (acts: ActsDone, key: string, text: string, at: string): ActsDone => Object.fromEntries([...Object.entries(acts), [key, { at, text }]].slice(-KEEP_ACTS))
