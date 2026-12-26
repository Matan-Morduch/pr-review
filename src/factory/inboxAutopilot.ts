import { TICKET_ID } from '../hub/hub'
import { ALWAYS_LABEL, canAlways } from './alwaysDo'
import { rowOf } from './autopilot'
import { STANDALONE } from './autopilotWork'
import { bugId, featureId, workItemId } from './ids'
import { WORK_ID } from '../work/work'
import type { BudgetFact, InboxAction, ProposalFact } from './inboxTypes'
import { isFailedCheck, type ProposalCard } from './proposals'
import { placeLink } from './shell/routes'

// The same row asked about again later is a new question, so its time is part of the click's name.
const answer = (label: string, act: 'accept' | 'always' | 'later', card: ProposalCard, ids: string[]): InboxAction => ({
  label,
  kind: 'request',
  request: { method: 'POST', path: '/api/proposals/act', body: { ids, act, key: `inbox:${act}:${ids[0]}:${ids.length}:${Date.parse(card.at)}` } },
})

const itemOf = (card: ProposalCard): string => {
  if (card.subjects.length === 1 && TICKET_ID.test(card.subjects[0])) return bugId(card.subjects[0])
  if (card.project === STANDALONE && card.subjects.length === 1 && WORK_ID.test(card.subjects[0])) return workItemId(card.subjects[0])
  return card.project === STANDALONE ? 'autopilot' : featureId(card.project)
}

export const proposalFacts = (cards: readonly ProposalCard[]): ProposalFact[] =>
  cards.map((card) => {
    const [first, ...rest] = card.options
    return {
      id: `${card.id}:${card.rows.length}`,
      item: itemOf(card),
      project: card.project === STANDALONE ? null : card.project,
      title: card.title,
      detail: card.why,
      policy: rowOf(card.action).name,
      at: card.at,
      yes: answer(first.label, 'accept', card, first.ids),
      no: answer('Not now', 'later', card, card.rows.map((row) => row.id)),
      ...(canAlways(card) ? { always: answer(ALWAYS_LABEL, 'always', card, first.ids) } : {}),
      ...(isFailedCheck(card) ? { afterCheck: { subject: card.subjects[0], ways: [first, ...rest].map((option) => answer(option.label, 'accept', card, option.ids)) } } : {}),
    }
  })

const LIMIT = { cap: 'Today’s runs are used up', budget: 'Today’s budget is used up' }

export const budgetFact = (limit: { reached: 'cap' | 'budget'; at: string; text: string } | null, waiting: number): BudgetFact | null =>
  limit && { text: `${LIMIT[limit.reached]}: ${limit.text}. Autopilot goes on at midnight, or when you raise the limit`, at: limit.at, waiting, raise: { label: 'Change the limits', kind: 'open', href: placeLink('settings', { section: 'general' }) } }

// "Move ANCR-7415 to Ready for QA" reads as "Move "Approver gets no email" to Ready for QA". With two ids the row says both by id.
export const namedTitle = (title: string, nameOf: (ticket: string) => string): string => {
  const ids = title.match(/\b[A-Z][A-Z0-9]{1,9}-\d{1,7}\b/g) ?? []
  const [only] = ids
  const name = ids.length === 1 && only ? nameOf(only) : ''
  return only && name ? title.replace(only, `"${name}"`) : title
}
