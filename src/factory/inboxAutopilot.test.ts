import { describe, expect, it } from 'vitest'
import { budgetFact, proposalFacts } from './inboxAutopilot'
import type { ProposalCard } from './proposals'

const card = (over: Partial<ProposalCard> = {}): ProposalCard => ({ id: 'ticket:ticket:ANCR-1', project: 'ANCR-1', action: 'ticket', title: 'Create 2 tickets', why: 'a, b', at: '2026-12-13T12:00:00.000Z', subjects: ['a', 'b'], rows: [{ id: 'p1', title: 'a', why: '' }, { id: 'p2', title: 'b', why: '' }], options: [{ label: 'Create 2 tickets', ids: ['p1', 'p2'] }], ...over })

describe('proposalFacts', () => {
  it('makes one row with one click for a batch', () => {
    const [fact] = proposalFacts([card()])
    expect(fact).toMatchObject({ item: 'feature:ANCR-1', policy: 'Create Linear tickets for dev-test bugs', yes: { label: 'Create 2 tickets', request: { path: '/api/proposals/act', body: { ids: ['p1', 'p2'], act: 'accept' } } }, no: { label: 'Not now', request: { body: { act: 'later' } } } })
    expect(proposalFacts([card()])[0].yes).toEqual(fact.yes)
    expect(proposalFacts([card({ at: '2026-12-14T12:00:00.000Z' })])[0].yes).not.toEqual(fact.yes)
  })

  it('leaves a failed check to its own row, and an alert without a project to itself', () => {
    const [failed] = proposalFacts([card({ id: 'check-failed:ANCR-1:ANCR-9', subjects: ['ANCR-9'], options: [{ label: 'Fix again, try 2 of 3', ids: ['p1'] }, { label: 'Revert #1', ids: ['p2'] }] })])
    expect(failed).toMatchObject({ item: 'bug:ANCR-9', afterCheck: { subject: 'ANCR-9', ways: [{ label: 'Fix again, try 2 of 3' }, { label: 'Revert #1' }] } })
    expect(proposalFacts([card({ project: 'standalone', subjects: ['Sync stuck'] })])[0]).toMatchObject({ item: 'autopilot', project: null })
  })
})

it('budgetFact says what is used up', () => {
  expect(budgetFact(null, 2)).toBeNull()
  expect(budgetFact({ reached: 'cap', at: 'x', text: '60 of 60 runs today' }, 2)).toMatchObject({ waiting: 2, text: expect.stringContaining('60 of 60 runs today') })
  expect(budgetFact({ reached: 'budget', at: 'x', text: '$40 of $40' }, 0)?.raise).toMatchObject({ label: 'Change the limits', href: expect.stringContaining('at=settings') })
})
