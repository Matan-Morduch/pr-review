import { describe, expect, it } from 'vitest'
import { EMPTY_DRAFT, guessOf, NEW_KINDS, readDraft, requestOf, startLabel, ticketIn } from './newWork'

const draft = (text: string, over: Partial<typeof EMPTY_DRAFT> = {}) => ({ ...EMPTY_DRAFT, text, ...over })
const LINEAR = 'https://linear.app/anchor/issue/ANCR-9301/resend'
const SLACK = 'https://x.slack.com/archives/C1/p1700000000000100'

describe('what the text looks like', () => {
  it.each([
    ['ANCR-1234', 'feature'],
    ['ancr-1234 Let clients resend an invoice', 'feature'],
    [LINEAR, 'feature'],
    [SLACK, 'bug'],
    ['https://anchor.sentry.io/issues/123', 'bug'],
    [`ANCR-1234 see ${SLACK}`, 'bug'],
    ['ANCR-9112 Late fee is wrong', 'bug'],
    ["The invoice page doesn't load for one vendor", 'bug'],
    ['Burn down the anchorlint baseline in billing/', 'task'],
    ['UTF-8 in the names of files', 'task'],
    ['Update the notes of ANCR-1234', 'task'],
    ['Idea: a weekly digest of merged fixes', 'idea'],
    ['Could we send the digest on Monday?', 'idea'],
  ])('%s is a %s', (text, kind) => {
    expect(guessOf(text)?.kind).toBe(kind)
  })
  it('nothing written is nothing yet', () => expect(guessOf('  \n')).toBeNull())
  it('your own choice goes before the guess', () => {
    expect(requestOf(draft('ANCR-1234 resend', { kind: 'idea' }))).toMatchObject({ body: { kind: 'idea', title: 'ANCR-1234 resend' } })
  })
  it('the ticket is the one it starts with or links to, not one named in between', () => {
    expect([ticketIn(`like ANCR-1 but ${LINEAR}`), ticketIn('ancr-22 as in ANCR-33'), ticketIn('after ANCR-33'), ticketIn('no id')]).toEqual(['ANCR-9301', 'ANCR-22', 'ANCR-33', null])
  })
})

describe('everything the old form could start', () => {
  it('a feature from a ticket id or a pasted link', () => {
    expect(requestOf(draft('ancr-9301'))).toEqual({ do: 'create', machine: null, body: { kind: 'ticket', ticket: 'ANCR-9301', links: [], notes: '' } })
    expect(requestOf(draft(LINEAR))).toMatchObject({ body: { ticket: 'ANCR-9301', links: [LINEAR], notes: '' } })
    expect(requestOf(draft('nothing here', { kind: 'feature' }))).toBeNull()
  })
  it('with what you know about the ticket, its design and a machine', () => {
    const notes = 'Dana wants it behind a flag https://claude.ai/design/p/1'
    expect(requestOf(draft(`ANCR-9301\n${notes}`, { machine: 'homebox' }))).toMatchObject({ machine: 'homebox', body: { ticket: 'ANCR-9301', notes, links: ['https://claude.ai/design/p/1'] } })
    expect(requestOf(draft(`${LINEAR} - ${notes}`))).toMatchObject({ body: { notes } })
  })
  it('a ticket you already work on, without a planning run', () => {
    const tracked = draft('ANCR-8052', { track: true, machine: 'homebox' })
    expect(requestOf(tracked)).toEqual({ do: 'track', ticket: 'ANCR-8052', machine: 'homebox' })
    expect([startLabel(tracked), startLabel(draft('ANCR-8052')), startLabel(draft('x', { track: true }))]).toEqual(['Track ANCR-8052', 'Start', 'Start'])
  })
  it('a bug, a task and an idea from a sentence, never from nothing', () => {
    for (const kind of NEW_KINDS) expect(requestOf(draft('  ', { kind }))).toBeNull()
    expect(requestOf(draft('Weekly digest\nmore', { kind: 'idea' }))).toMatchObject({ body: { kind: 'idea', title: 'Weekly digest', notes: 'Weekly digest\nmore' } })
    expect(requestOf(draft('Clean up', { kind: 'task' }))).toMatchObject({ body: { kind: 'task', title: 'Clean up', notes: 'Clean up' } })
    expect(requestOf(draft(`see ${SLACK}`))).toMatchObject({ body: { kind: 'alert', links: [SLACK], notes: `see ${SLACK}` } })
  })
})

describe('a kept draft', () => {
  it('of the old form keeps the ticket, the notes and the machine', () => {
    expect(readDraft('{"kind":"feature","ticket":"ANCR-1","text":"behind a flag","track":false,"machine":"homebox"}')).toEqual({ text: 'ANCR-1\nbehind a flag', kind: 'feature', track: false, machine: 'homebox' })
    expect(readDraft('{"kind":"bug","ticket":"ANCR-1","text":"a","track":true,"machine":null}')).toEqual({ text: 'a', kind: 'bug', track: true, machine: null })
  })
  it('of the old form without a word is empty, so the app guesses', () => {
    expect(readDraft('{"kind":"bug","ticket":"","text":"","track":false,"machine":null}')).toEqual(EMPTY_DRAFT)
  })
  it('that is broken is empty', () => {
    expect(readDraft('{oops')).toEqual(EMPTY_DRAFT)
    expect(readDraft('{"kind":"nope","text":"a"}')).toEqual(draft('a'))
  })
  it('comes back as it was', () => {
    const mine = draft('ANCR-1 x', { track: true })
    expect(readDraft(JSON.stringify(mine))).toEqual(mine)
  })
})
