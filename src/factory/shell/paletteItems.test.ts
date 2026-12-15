import { describe, expect, it } from 'vitest'
import type { WorkItemView } from '../itemTypes'
import { matchesOf, type PaletteEntry } from './palette'
import { groupOfPr, itemEntries } from './paletteItems'
import { itemLink } from './routes'

const item = (over: Partial<WorkItemView>): WorkItemView =>
  ({
    id: 'work:w-1',
    aliases: [],
    kind: 'idea',
    title: 'Weekly digest of merged fixes',
    ticket: null,
    ticketState: null,
    ticketUrl: null,
    project: null,
    alsoUnder: [],
    workId: 'w-1',
    machine: null,
    source: null,
    stage: 'understand',
    track: [],
    next: { who: 'you', tone: 'you', text: 'Next: you, keep talking or ask for cards', sub: '', action: null, more: [] },
    bar: [],
    prCount: 0,
    group: 'active',
    waitingOn: [],
    auto: null,
    hold: null,
    updatedAt: null,
    error: null,
    ...over,
  }) as WorkItemView

const names = { nameOf: (id: string) => ({ 'ANCR-5621': 'Sales tax by state' })[id] ?? '' }

describe('⌘K finds every work item', () => {
  const items = [
    item({}),
    item({ id: 'work:w-2', workId: 'w-2', kind: 'task', title: 'Burn down the lint baseline of the billing package', next: { who: 'you', tone: 'you', text: 'Next: you, approve the plan', sub: '', action: null, more: [] } }),
    item({ id: 'task:imp:ANCR-5621:I-1', workId: null, kind: 'task', title: 'Same thing on the phone', project: 'ANCR-5621', source: 'asked in Slack' }),
    item({ id: 'bug:ANCR-7001', kind: 'bug', title: 'Refund email says "undefined"', ticket: 'ANCR-7001' }),
    item({ id: 'work:w-3', workId: 'w-3', title: 'An old idea', group: 'archived' }),
    item({ id: 'feature:ANCR-5621', kind: 'feature', title: 'Sales tax by state', ticket: 'ANCR-5621' }),
  ]
  const known = new Set([itemLink('feature:ANCR-5621')])
  const entries: PaletteEntry[] = itemEntries(items, known, names)
  const titles = (typed: string) => matchesOf(entries, typed).map((entry) => entry.title)

  it('finds an idea, a task, a request and a bug by their words', () => {
    expect(titles('weekly digest')).toEqual(['Weekly digest of merged fixes'])
    expect(titles('lint baseline')).toEqual(['Burn down the lint baseline of the billing package'])
    expect(titles('refund')).toEqual(['Refund email says "undefined"'])
    expect(titles('ANCR-7001')).toEqual(['Refund email says "undefined"'])
  })
  it('names the kind, what is next, and the project by its name', () => {
    expect(entries.find((entry) => entry.title === 'Weekly digest of merged fixes')).toMatchObject({ kind: 'Idea', detail: 'Next: you, keep talking or ask for cards', tone: 'you', href: itemLink('work:w-1') })
    const request = entries.find((entry) => entry.title === 'Same thing on the phone')
    expect(request).toMatchObject({ kind: 'Request' })
    expect(request?.detail).toContain('Sales tax by state')
    expect(titles('sales tax phone')).toEqual(['Same thing on the phone'])
  })
  it('finds an idea by its kind word', () => {
    expect(titles('idea')).toContain('Weekly digest of merged fixes')
  })
  it('does not list a project twice, and puts archived items last', () => {
    expect(entries.some((entry) => entry.href === itemLink('feature:ANCR-5621'))).toBe(false)
    expect(entries.find((entry) => entry.title === 'An old idea')?.detail).toMatch(/^Archived/)
    expect(titles('idea').at(-1)).toBe('An old idea')
  })
  it('groups each item as open, in QA or closed by its state', () => {
    const groupOf = (over: Partial<WorkItemView>) => itemEntries([item(over)], new Set(), names)[0]?.group
    expect(groupOf({})).toBe('open')
    expect(groupOf({ group: 'waiting', ticketState: 'In Progress' })).toBe('open')
    expect(groupOf({ group: 'waiting', ticket: 'ANCR-1', ticketState: 'Ready for QA' })).toBe('qa')
    expect(groupOf({ ticket: 'ANCR-1', ticketState: 'In QA' })).toBe('qa')
    expect(groupOf({ ticket: 'ANCR-1', ticketState: 'QA Failed' })).toBe('open')
    expect(groupOf({ id: 'task:imp:ANCR-8052:I-1', kind: 'task', ticket: null, ticketState: 'Ready for QA' })).toBe('open')
    expect(groupOf({ group: 'finished', ticketState: 'Done' })).toBe('closed')
    expect(groupOf({ group: 'finished', ticketState: 'Ready for QA' })).toBe('closed')
    expect(groupOf({ group: 'archived' })).toBe('closed')
  })
  it('groups a merged or closed PR as closed and any other as open', () => {
    expect(groupOfPr('merged')).toBe('closed')
    expect(groupOfPr('closed')).toBe('closed')
    expect(groupOfPr('review')).toBe('open')
    expect(groupOfPr('queued')).toBe('open')
  })
})
