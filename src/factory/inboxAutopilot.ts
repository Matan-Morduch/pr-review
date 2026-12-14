import { TICKET_ID } from '../hub/hub'
import { rowOf } from './autopilot'
import { STANDALONE } from './autopilotWork'
import { bugId, featureId } from './ids'
import type { BudgetFact, InboxAction, ProposalFact } from './inboxTypes'
import { isFailedCheck, type ProposalCard } from './proposals'
import { placeLink } from './shell/routes'

// The same row asked about again later is a new question, so its time is part of the click's name.
const answer = (label: string, act: 'accept' | 'later', card: ProposalCard, ids: string[]): InboxAction => ({
  label,
  kind: 'request',
  request: { method: 'POST', path: '/api/proposals/act', body: { ids, act, key: `inbox:${act}:${ids[0]}:${ids.length}:${Date.parse(card.at)}` } },
})

const itemOf = (card: ProposalCard): string => {
  if (card.subjects.length === 1 && TICKET_ID.test(card.subjects[0])) return bugId(card.subjects[0])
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
      ...(isFailedCheck(card) ? { afterCheck: { subject: card.subjects[0], ways: [first, ...rest].map((option) => answer(option.label, 'accept', card, option.ids)) } } : {}),
    }
  })

const LIMIT = { cap: 'Today’s runs are used up', budget: 'Today’s budget is used up' }

export const budgetFact = (limit: { reached: 'cap' | 'budget'; at: string; text: string } | null, waiting: number): BudgetFact | null =>
  limit && { text: `${LIMIT[limit.reached]}: ${limit.text}. Autopilot goes on at midnight, or when you raise the limit`, at: limit.at, waiting, raise: { label: 'Change the limits', kind: 'open', href: placeLink('settings', { section: 'general' }) } }
