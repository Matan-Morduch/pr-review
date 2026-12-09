import { describe, expect, it } from 'vitest'
import { closeChecklist, flagNamesIn, repairPrs, type CloseFacts } from './closing'

const facts = (change: Partial<CloseFacts> = {}): CloseFacts => ({
  ticketState: { name: 'In Progress', type: 'started' },
  prs: [{ number: 14349, title: 'fix(billing): [ANCR-8419] the Bill modal drops a discount', merged: true, open: false, devTested: true }],
  flags: [],
  ticked: [],
  replySent: false,
  ...change,
})

describe('flags and repairs named by the fix', () => {
  it('finds flag-like names in titles and summaries', () => {
    expect(flagNamesIn(['fix: [ANCR-8419] previews, behind TOTALS_PREVIEW_PRICES_PRICE_INCREASES', 'Behind TOTALS_PREVIEW_PRICES_PRICE_INCREASES (closed)', 'go/servers ANCR-8419 x'])).toEqual(['TOTALS_PREVIEW_PRICES_PRICE_INCREASES'])
  })

  it('finds pull requests that repair data or run a migration', () => {
    expect(repairPrs([{ number: 14371, title: 'fix(migration-tool): [ANCR-9150] repair bill-in-stages stages', merged: true, open: false, devTested: false }, { number: 14381, title: 'fix(relationships): refuse', merged: true, open: false, devTested: true }]).map((pr) => pr.number)).toEqual([14371])
  })
})

describe('the Done checklist of a fixed investigation', () => {
  it('is ready when every fix is merged and dev tested and no flag is in the code', () => {
    const list = closeChecklist(facts({ flags: [{ name: 'TOTALS_PREVIEW_PRICES_PRICE_INCREASES', inCode: false }] }))
    expect(list.items.map((item) => [item.id, item.state])).toEqual([
      ['merged', 'done'],
      ['devtest', 'done'],
      ['flag:TOTALS_PREVIEW_PRICES_PRICE_INCREASES', 'done'],
      ['reply', 'you'],
    ])
    expect(list.items[2].note).toBe('Named by the fix, but not in the code on master: nothing to open')
    expect(list.ready).toBe(true)
  })

  it('waits for open pull requests and a failed dev test', () => {
    const list = closeChecklist(facts({ prs: [{ number: 1, title: 'a', merged: false, open: true, devTested: false }] }))
    expect(list.items.slice(0, 2).map((item) => [item.id, item.state, item.note])).toEqual([
      ['merged', 'todo', '#1 still open'],
      ['devtest', 'todo', 'No passed dev test on demo yet'],
    ])
    expect(list.ready).toBe(false)
  })

  it('needs your tick for a flag in the code and for a data repair', () => {
    const repair = { number: 14371, title: 'fix(migration-tool): [ANCR-9150] repair stages', merged: true, open: false, devTested: false }
    const list = closeChecklist(facts({ prs: [...facts().prs, repair], flags: [{ name: 'SOME_NEW_FLAG', inCode: true }] }))
    expect(list.items.filter((item) => item.tick).map((item) => [item.id, item.state])).toEqual([
      ['flag:SOME_NEW_FLAG', 'you'],
      ['repair:14371', 'you'],
    ])
    expect(list.ready).toBe(false)
    expect(closeChecklist(facts({ prs: [...facts().prs, repair], flags: [{ name: 'SOME_NEW_FLAG', inCode: true }], ticked: ['flag:SOME_NEW_FLAG', 'repair:14371'] })).ready).toBe(true)
  })

  it('counts a repair pull request as tested by its repair, not by a dev test', () => {
    const repair = { number: 14371, title: 'repair data', merged: true, open: false, devTested: false }
    expect(closeChecklist(facts({ prs: [repair], ticked: ['repair:14371'] })).items.find((item) => item.id === 'devtest')?.state).toBe('todo')
  })

  it('marks the reply sent, and says a Done ticket only needs the close', () => {
    const list = closeChecklist(facts({ replySent: true, ticketState: { name: 'Done', type: 'completed' } }))
    expect(list.items.at(-1)).toMatchObject({ id: 'reply', state: 'done' })
    expect(list.ticketDone).toBe(true)
  })
})
