import { describe, expect, it } from 'vitest'
import { EMPTY_DRAFT, readDraft, requestOf, startLabel } from './newWork'

describe('New…', () => {
  it('starts a feature from a ticket id or a pasted link', () => {
    expect(requestOf({ ...EMPTY_DRAFT, ticket: 'ancr-9301' })).toMatchObject({ do: 'create', body: { kind: 'ticket', ticket: 'ANCR-9301', links: [] } })
    const link = 'https://linear.app/anchor/issue/ANCR-9301/resend'
    expect(requestOf({ ...EMPTY_DRAFT, ticket: link })).toMatchObject({ body: { ticket: 'ANCR-9301', links: [link] } })
    expect(requestOf({ ...EMPTY_DRAFT, ticket: 'nothing here' })).toBeNull()
  })
  it('gives what you know about a ticket, and its design, to the first run', () => {
    const text = 'Dana wants it behind a flag https://claude.ai/design/p/1'
    expect(requestOf({ ...EMPTY_DRAFT, ticket: 'ANCR-9301', text })).toMatchObject({ body: { notes: text, links: ['https://claude.ai/design/p/1'] } })
  })
  it('tracks a ticket you already work on, without a planning run', () => {
    const draft = { ...EMPTY_DRAFT, ticket: 'ANCR-8052', track: true, machine: 'homebox' }
    expect(requestOf(draft)).toEqual({ do: 'track', ticket: 'ANCR-8052', machine: 'homebox' })
    expect(startLabel(draft)).toBe('Track ANCR-8052')
  })
  it('needs a sentence for a bug, a task or an idea', () => {
    for (const kind of ['bug', 'task', 'idea'] as const) expect(requestOf({ ...EMPTY_DRAFT, kind, text: '  ' })).toBeNull()
    expect(requestOf({ ...EMPTY_DRAFT, kind: 'idea', text: 'Weekly digest\nmore' })).toMatchObject({ body: { kind: 'idea', title: 'Weekly digest', notes: 'Weekly digest\nmore' } })
    expect(requestOf({ ...EMPTY_DRAFT, kind: 'bug', text: 'see https://x.slack.com/archives/C/p1' })).toMatchObject({ body: { kind: 'alert', links: ['https://x.slack.com/archives/C/p1'] } })
  })
  it('reads a broken draft as empty', () => {
    expect(readDraft('{oops')).toEqual(EMPTY_DRAFT)
    expect(readDraft('{"kind":"nope","text":"a"}')).toEqual({ ...EMPTY_DRAFT, text: 'a' })
  })
})
