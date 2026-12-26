import { describe, expect, it } from 'vitest'
import { createFamilies } from '../../server/ticketFamilies'

const family = (title: string) => ({ title, parents: [] })

describe('reading names and parents from Linear', () => {
  it('asks once per ticket and hour, sorted and without doubles', async () => {
    const asked: string[][] = []
    let now = 0
    const read = createFamilies(async (tickets) => (asked.push([...tickets]), Object.fromEntries(tickets.map((ticket) => [ticket, family(ticket)]))), () => now)
    expect(Object.keys(await read(['ANCR-2', 'ancr-1', 'ANCR-1']))).toEqual(['ANCR-2', 'ANCR-1'])
    await read(['ANCR-1', 'ANCR-2', 'ANCR-3'])
    expect(asked).toEqual([['ANCR-1', 'ANCR-2'], ['ANCR-3']])
    now = 61 * 60_000
    await read(['ANCR-1'])
    expect(asked).toHaveLength(3)
  })

  it('one ticket that does not exist does not cost the others their name', async () => {
    let questions = 0
    const read = createFamilies(async (tickets) => {
      questions += 1
      if (tickets.includes('ANCR-99')) throw new Error('Entity not found: Issue')
      return Object.fromEntries(tickets.map((ticket) => [ticket, family(ticket)]))
    })
    const wanted = ['ANCR-1', 'ANCR-2', 'ANCR-3', 'ANCR-99']
    expect(Object.keys(await read(wanted))).toEqual(['ANCR-1', 'ANCR-2', 'ANCR-3'])
    const before = questions
    await read(wanted)
    expect(questions).toBe(before)
  })

  it('a Linear that is down is an error, and is asked again', async () => {
    let down = true
    const read = createFamilies(async () => {
      if (down) throw new Error('Linear answered 502')
      return { 'ANCR-1': family('Back') }
    })
    await expect(read(['ANCR-1'])).rejects.toThrow('502')
    down = false
    expect((await read(['ANCR-1']))['ANCR-1'].title).toBe('Back')
  })

  it('does not ask again after a restart for what was kept within the hour', async () => {
    let kept: Parameters<NonNullable<Parameters<typeof createFamilies>[2]>['save']>[0] | null = null
    const store = { read: async () => kept, save: async (value: NonNullable<typeof kept>) => void (kept = value) }
    const asked: string[] = []
    const ask = async (tickets: readonly string[]) => (asked.push(...tickets), Object.fromEntries(tickets.map((ticket) => [ticket, family(ticket)])))
    await createFamilies(ask, () => 0, store)(['ANCR-1'])
    expect(await createFamilies(ask, () => 60_000, store)(['ANCR-1', 'ANCR-2'])).toEqual({ 'ANCR-1': family('ANCR-1'), 'ANCR-2': family('ANCR-2') })
    expect(asked).toEqual(['ANCR-1', 'ANCR-2'])
  })
})
