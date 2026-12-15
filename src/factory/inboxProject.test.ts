import { describe, expect, it } from 'vitest'
import { inboxProjectOf, projectLink } from './inboxProject'
import type { InboxRow } from './inboxTypes'

const row = (number: number, over: Partial<InboxRow> = {}): InboxRow => ({
  key: `review:${number}`,
  item: `pr:anchor-g/mono#${number}`,
  project: 'A-1',
  place: { project: { id: 'A-1', name: 'One home for rules' }, sub: null },
  pr: { id: `pr:anchor-g/mono#${number}`, repo: 'anchor-g/mono', number },
  rule: 'review',
  bucket: 'blocked',
  what: 'Ready to review',
  name: `Part ${number}`,
  title: `Ready to review · #${number}`,
  detail: `Part ${number}`,
  since: null,
  blocks: 0,
  blocksText: null,
  effort: null,
  why: '',
  tone: 'you',
  shape: '●',
  primary: { label: 'Start review', kind: 'open', href: `?pr=${number}&view=review` },
  secondary: [],
  mutable: true,
  signature: '',
  replies: null,
  deskKey: null,
  ...over,
})

describe('the link of a sidebar project', () => {
  const grown = new Map([['A-2', 'work:w1']])

  it('opens the project page, never the Inbox', () => {
    expect(projectLink({ ticket: 'A-1' }, grown)).toBe('?item=feature%3AA-1')
    expect(projectLink({ ticket: 'A-1', untracked: true }, grown)).toBe('?item=feature%3AA-1')
  })

  it('opens the task a ticket you do not track grew from', () => {
    expect(projectLink({ ticket: 'A-2', untracked: true }, grown)).toBe('?item=work%3Aw1')
  })
})

describe('a project only the Inbox knows', () => {
  const blocked = row(12704, { title: 'Ready to review · #12704 · blocks 3 PRs', blocks: 3 })
  const fresh = row(12707, { bucket: 'new', key: 'review:12707' })
  const other = row(99, { project: 'B-1', place: { project: { id: 'B-1', name: 'Else' }, sub: null } })

  it('is its rows, with the name the Inbox gives it', () => {
    const found = inboxProjectOf('A-1', { blocked: [blocked, other], fresh: [fresh] })
    expect(found).toMatchObject({ ticket: 'A-1', title: 'One home for rules', blocked: [blocked], fresh: [fresh] })
  })

  it('has no page when the Inbox has no rows of it', () => {
    expect(inboxProjectOf('C-1', { blocked: [blocked], fresh: [fresh] })).toBeNull()
  })

  it('says the next step from the row that blocks you most', () => {
    expect(inboxProjectOf('A-1', { blocked: [blocked], fresh: [fresh] })?.next).toEqual({ tone: 'you', text: 'Next: you, ready to review · #12704 · blocks 3 PRs', sub: 'Part 12704', action: blocked.primary })
  })

  it('with nothing blocked, the next step is the first new row', () => {
    expect(inboxProjectOf('A-1', { blocked: [], fresh: [fresh] })?.next).toEqual({ tone: 'you', text: 'New for you: ready to review · #12707', sub: 'Part 12707', action: fresh.primary })
  })
})
