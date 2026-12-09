import { describe, expect, it } from 'vitest'
import { readTicketEdit, saveTicketEdit, TICKET_EDITS } from './ticketDraftEdit'

const memory = () => {
  const values = new Map<string, string>()
  return { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => void values.set(key, value), values }
}

const draft = { title: 'Payouts blocked', description: '## What\nStripe debit refused' }

describe('half-edited ticket draft kept across a reload', () => {
  it('has no edit before anything is typed', () => {
    expect(readTicketEdit(memory(), 'w-1', draft)).toBeNull()
  })

  it('keeps the edit per work item', () => {
    const storage = memory()
    saveTicketEdit(storage, 'w-1', draft, { title: 'Payouts blocked for 3 SPs', description: draft.description })
    expect(readTicketEdit(storage, 'w-1', draft)).toEqual({ title: 'Payouts blocked for 3 SPs', description: draft.description })
    expect(readTicketEdit(storage, 'w-2', draft)).toBeNull()
  })

  it('forgets an edit that matches the draft again', () => {
    const storage = memory()
    saveTicketEdit(storage, 'w-1', draft, { title: 'x', description: draft.description })
    saveTicketEdit(storage, 'w-1', draft, draft)
    expect(readTicketEdit(storage, 'w-1', draft)).toBeNull()
    expect(storage.values.get(TICKET_EDITS)).toBe('{}')
  })

  it('forgets a clear', () => {
    const storage = memory()
    saveTicketEdit(storage, 'w-1', draft, { title: 'x', description: 'y' })
    saveTicketEdit(storage, 'w-1', draft, null)
    expect(readTicketEdit(storage, 'w-1', draft)).toBeNull()
  })

  it('drops an edit made on an older draft when Claude drafted again', () => {
    const storage = memory()
    saveTicketEdit(storage, 'w-1', draft, { title: 'x', description: 'y' })
    expect(readTicketEdit(storage, 'w-1', { title: 'New draft', description: 'new' })).toBeNull()
  })

  it('survives broken stored data', () => {
    const storage = memory()
    storage.setItem(TICKET_EDITS, 'not json')
    expect(readTicketEdit(storage, 'w-1', draft)).toBeNull()
    storage.setItem(TICKET_EDITS, '{"w-1":{"title":3}}')
    expect(readTicketEdit(storage, 'w-1', draft)).toBeNull()
  })
})
