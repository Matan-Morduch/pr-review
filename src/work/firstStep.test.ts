import { describe, expect, it } from 'vitest'
import { firstStep, IDEA_OPENING } from './work'
import { workIntro } from './prompts'
import { emptyWork, readsLinkFirst } from './work'

describe('firstStep', () => {
  it('reads a claude.ai link on the team machine first, then goes on with the usual step', () => {
    expect(firstStep('idea', { canvas: true, team: true, now: false })).toEqual({ step: 'design', then: { step: 'ask', text: IDEA_OPENING } })
    expect(firstStep('task', { canvas: true, team: true, now: true })).toEqual({ step: 'design', then: { step: 'task-plan', thenRun: true } })
    expect(firstStep('ticket', { canvas: true, team: true, now: false })).toEqual({ step: 'design', thenUnderstand: true })
  })

  it('starts the usual step right away without a link or a team machine', () => {
    expect(firstStep('idea', { canvas: false, team: true, now: false })).toEqual({ step: 'ask', text: IDEA_OPENING })
    expect(firstStep('task', { canvas: true, team: false, now: false })).toEqual({ step: 'task-plan', thenRun: false })
    expect(firstStep('alert', { canvas: true, team: true, now: false })).toEqual({ step: 'investigate' })
  })
})

describe('workIntro', () => {
  it('tells Claude where the copy of the read link is', () => {
    const item = { ...emptyWork('w-1', 'idea', 'dev-vm', '2026-12-07T00:00:00Z'), design: [{ name: 'Void and Unvoid Bugs', title: 'Bug list', summary: 'Five bugs.', file: 'Void.html' }] }
    expect(workIntro(item, '~/w/w-1/files', '/wt')).toContain('saved on this machine in ~/w/w-1/design')
  })
})

describe('readsLinkFirst', () => {
  const base = { ...emptyWork('w-1', 'task', 'dev-vm', '2026-12-07T00:00:00Z'), links: [{ url: 'https://claude.ai/artifact/x', kind: 'canvas' as const, addedAt: '', sentAt: null }] }

  it('sends an idea or task step to the team machine first while its claude.ai link was never read', () => {
    expect(readsLinkFirst(base, 'task-plan', true)).toBe(true)
    expect(readsLinkFirst({ ...base, kind: 'idea' }, 'ask', true)).toBe(true)
  })

  it('goes straight on once a read was tried, without a link, a team machine, or for the read itself', () => {
    expect(readsLinkFirst({ ...base, designReadAt: '2026-12-07T01:00:00Z' }, 'task-plan', true)).toBe(false)
    expect(readsLinkFirst({ ...base, links: [] }, 'task-plan', true)).toBe(false)
    expect(readsLinkFirst(base, 'task-plan', false)).toBe(false)
    expect(readsLinkFirst(base, 'design', true)).toBe(false)
    expect(readsLinkFirst({ ...base, kind: 'ticket' }, 'understand', true)).toBe(false)
  })
})
