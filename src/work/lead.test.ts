import { describe, expect, it } from 'vitest'
import { leadItem, leadsByTicket, sharedThread, takeQueue } from './lead'
import type { Slice } from './work'

const slice: Slice = { id: 'S1', title: 'First', lane: 'main', dependsOn: [], tasks: 2, summary: '' }

const item = (change: Record<string, unknown> = {}) => ({
  id: 'w-one',
  kind: 'ticket' as const,
  ticket: 'ANCR-1',
  archived: false,
  started: true,
  sessionId: '11111111-1111-1111-1111-111111111111',
  slices: [slice],
  createdAt: '2026-12-01T10:00:00.000Z',
  ...change,
})

describe('leadItem', () => {
  it('picks the ticket work item whose session wrote the spec and split it', () => {
    expect(leadItem([item()], 'ancr-1')?.id).toBe('w-one')
  })

  it('skips items that are not a split spec of this ticket', () => {
    const others = [
      item({ id: 'w-other', ticket: 'ANCR-2' }),
      item({ id: 'w-alert', kind: 'alert' }),
      item({ id: 'w-closed', archived: true }),
      item({ id: 'w-fresh', started: false }),
      item({ id: 'w-nosession', sessionId: null }),
      item({ id: 'w-unsplit', slices: [] }),
    ]
    expect(leadItem(others, 'ANCR-1')).toBeNull()
  })

  it('keeps a fresh lead that has not answered yet', () => {
    expect(leadItem([item({ started: false, freshLead: true })], 'ANCR-1')?.id).toBe('w-one')
  })

  it('takes the newest when a ticket has more than one', () => {
    expect(leadItem([item({ id: 'w-old' }), item({ id: 'w-new', createdAt: '2026-12-05T10:00:00.000Z' })], 'ANCR-1')?.id).toBe('w-new')
  })
})

describe('leadsByTicket', () => {
  it('maps each ticket that has a lead to its work item', () => {
    expect(leadsByTicket([item(), item({ id: 'w-two', ticket: 'ANCR-2', slices: [] })])).toEqual({ 'ANCR-1': 'w-one' })
  })
})

describe('sharedThread', () => {
  it('shows the work chat and the project console of the lead as one conversation, in time order', () => {
    const thread = sharedThread(
      [
        { role: 'me', text: 'Build all slices', at: '2026-12-01T10:00:00.000Z' },
        { role: 'claude', text: 'Built.', at: '2026-12-01T12:00:00.000Z' },
      ],
      [
        { role: 'me', text: 'What is next?', at: '2026-12-02T09:00:00.000Z' },
        { role: 'claude', text: 'Review S1.', at: '2026-12-02T09:05:00.000Z', actions: [{ status: 'proposed' }, { status: 'done' }], handoffs: [{ state: 'proposed' }] },
      ],
    )
    expect(thread.map((entry) => [entry.text, entry.fromProject, entry.waiting])).toEqual([
      ['Build all slices', false, 0],
      ['Built.', false, 0],
      ['What is next?', true, 0],
      ['Review S1.', true, 2],
    ])
  })
})

describe('takeQueue', () => {
  it('sends one waiting message as it is', () => {
    expect(takeQueue([{ text: 'Rename the marker', at: '1', to: 'work' }])).toEqual({ send: { to: 'work', text: 'Rename the marker' }, rest: [] })
  })

  it('sends every message for the same chat together, numbered, and keeps the others for the next turn', () => {
    const { send, rest } = takeQueue([
      { text: 'First', at: '1', to: 'lead' },
      { text: 'From the work chat', at: '2', to: 'work' },
      { text: 'Second', at: '3', to: 'lead' },
    ])
    expect(send).toEqual({ to: 'lead', text: 'Matan sent these while you were working:\n\n1. First\n\n2. Second' })
    expect(rest).toEqual([{ text: 'From the work chat', at: '2', to: 'work' }])
  })

  it('has nothing to send from an empty queue', () => {
    expect(takeQueue([]).send).toBeNull()
  })
})
