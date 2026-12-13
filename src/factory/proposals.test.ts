import { describe, expect, it } from 'vitest'
import type { Candidate } from './autopilotWork'
import { type Proposal, proposalCards, reconcileProposals, withAct } from './proposals'

const NOW = '2026-12-13T12:00:00.000Z'
const LATER = '2026-12-14T12:00:00.000Z'
const ticket = (name: string, over: Partial<Candidate> = {}): Candidate => ({ key: `ticket:${name}`, action: 'ticket', project: 'ANCR-1', subject: name, title: `Create a ticket: ${name}`, why: 'dev test', doing: { type: 'job', request: { kind: 'ticket', subject: name, input: {} } }, ...over })
const ids = () => {
  let count = 0
  return () => `p${(count += 1)}`
}
const open = (...wanted: Candidate[]): Proposal[] => reconcileProposals([], 'ANCR-1', wanted, NOW, ids()).proposals

describe('reconcileProposals', () => {
  it('keeps one proposal per reason, however often the state is read', () => {
    const first = open(ticket('a'), ticket('b'))
    const again = reconcileProposals(first, 'ANCR-1', [ticket('a'), ticket('b')], LATER, ids())
    expect(again.proposals).toEqual(first)
    expect(again.opened).toEqual([])
  })

  it('goes away with its reason and comes back with it', () => {
    const left = reconcileProposals(open(ticket('a')), 'ANCR-1', [], LATER, ids())
    expect(left.gone.map((proposal) => proposal.key)).toEqual(['ticket:a'])
    expect(proposalCards(left.proposals, LATER)).toEqual([])
    expect(reconcileProposals(left.proposals, 'ANCR-1', [ticket('a')], LATER, ids()).opened).toHaveLength(1)
  })

  it('never asks again about what you answered, and leaves other projects alone', () => {
    const answered = open(ticket('a'), ticket('b')).map((proposal, position): Proposal => ({ ...proposal, state: position === 0 ? 'accepted' : 'dismissed' }))
    expect(reconcileProposals(answered, 'ANCR-1', [ticket('a'), ticket('b')], LATER, ids()).opened).toEqual([])
    expect(reconcileProposals(open(ticket('a')), 'ANCR-2', [], LATER, ids()).gone).toEqual([])
  })

  it('brings back a "not now" after its time', () => {
    const waiting = open(ticket('a')).map((proposal): Proposal => ({ ...proposal, state: 'later', until: '2026-12-13T18:00:00.000Z' }))
    expect(proposalCards(waiting, NOW)).toEqual([])
    expect(proposalCards(waiting, LATER)).toHaveLength(1)
    expect(reconcileProposals(waiting, 'ANCR-1', [ticket('a')], LATER, ids()).proposals[0].state).toBe('open')
  })
})

describe('proposalCards', () => {
  it('batches the same action of one project', () => {
    const [card] = proposalCards(open(ticket('a'), ticket('b'), ticket('c')), NOW)
    expect(card).toMatchObject({ title: 'Create 3 tickets', options: [{ label: 'Create 3 tickets', ids: ['p1', 'p2', 'p3'] }] })
  })

  it('puts fix again and revert on one card', () => {
    const failed = (title: string, kind: 'fix' | 'revert') => ticket(title, { action: 'fix', subject: 'ANCR-9', title, doing: { type: 'job', request: { kind, subject: 'ANCR-9', input: {} } } })
    const cards = proposalCards(open(failed('Revert #14790', 'revert'), failed('Fix again, try 2 of 3', 'fix')), NOW)
    expect(cards).toHaveLength(1)
    expect(cards[0].options.map((option) => option.label)).toEqual(['Fix again, try 2 of 3', 'Revert #14790'])
  })
})

it('remembers a limited number of clicks', () => {
  const acts = Array.from({ length: 400 }, (_, position) => `k${position}`).reduce((before, key) => withAct(before, key, 'done', NOW), {})
  expect(Object.keys(acts)).toHaveLength(300)
  expect(acts).toHaveProperty('k399')
})
