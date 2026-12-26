import { describe, expect, it } from 'vitest'
import type { InboxRow } from '../inboxTypes'
import { badgeHref, badgeLines } from './badge'

const row = (key: string, extra: Partial<InboxRow> = {}): InboxRow => ({ key, project: 'ANCR-1', title: `Ready to review · #${key}`, rule: 'review', primary: { label: 'Start review', kind: 'open', href: `?pr=${key}` }, mutable: true, signature: `sig-${key}`, ...extra }) as InboxRow
const INBOX = '?at=inbox&in=ANCR-1'

describe('the count beside a project', () => {
  it('lists the rows it counts, each with the way to open it', () => {
    const lines = badgeLines([row('10'), row('11', { project: 'ANCR-2' }), row('12', { title: 'Question from Claude · Late fees', rule: 'question', primary: { label: 'Answer', kind: 'answer', href: '?item=work%3Aw-1', request: { method: 'POST', path: '/api/work/step' } } })], 'ANCR-1')
    expect(lines).toEqual([
      { key: '10', title: 'Ready to review · #10', open: { label: 'Start review', href: '?pr=10' }, dismiss: null },
      { key: '12', title: 'Question from Claude · Late fees', open: { label: 'Answer', href: '?item=work%3Aw-1' }, dismiss: null },
    ])
  })

  it('opens what a row would do by itself, and never sends its request from the sidebar', () => {
    const [fix] = badgeLines([row('c1', { rule: 'failed-check', primary: { label: 'Fix again (try 2 of 3)', kind: 'request', href: '?project=ANCR-1&ticket=ANCR-9', request: { method: 'POST', path: '/api/jobs' } } })], 'ANCR-1')
    expect(fix.open).toEqual({ label: 'Open', href: '?project=ANCR-1&ticket=ANCR-9' })
    const [nowhere] = badgeLines([row('b1', { rule: 'timer', primary: { label: 'Try again', kind: 'request', request: { method: 'POST', path: '/api/try' } } })], 'ANCR-1')
    expect(nowhere.open).toEqual({ label: 'Show in the Inbox', href: INBOX })
  })

  it('a failure can be dismissed from the list, a review or a question cannot', () => {
    const [failed, check, stopped, review] = badgeLines([row('f', { rule: 'failed-step' }), row('c', { rule: 'failed-check' }), row('m', { rule: 'failed-check', mutable: false }), row('r')], 'ANCR-1')
    expect([failed.dismiss, check.dismiss, stopped.dismiss, review.dismiss]).toEqual([{ key: 'f', signature: 'sig-f' }, { key: 'c', signature: 'sig-c' }, null, null])
  })

  it('a count of one opens that row; more open them in the Inbox', () => {
    expect(badgeHref(badgeLines([row('10')], 'ANCR-1'), 'ANCR-1')).toBe('?pr=10')
    expect(badgeHref(badgeLines([row('10'), row('11')], 'ANCR-1'), 'ANCR-1')).toBe(INBOX)
    expect(badgeHref([], 'ANCR-1')).toBe(INBOX)
  })
})
