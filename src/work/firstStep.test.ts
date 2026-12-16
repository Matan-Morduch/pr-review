import { describe, expect, it } from 'vitest'
import { firstStep, IDEA_OPENING } from './work'
import { workIntro } from './prompts'
import { afterDesignRead, emptyWork, readsLinkFirst, staleAfterDesign } from './work'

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
  })

  it('reads the design before each planning step of a ticket while a canvas is unread, also one added after the last read', () => {
    const ticket = { ...base, kind: 'ticket' as const }
    expect(readsLinkFirst(ticket, 'understand', true)).toBe(true)
    expect(readsLinkFirst(ticket, 'plan', true)).toBe(true)
    const read = { ...ticket, designReadAt: '2026-12-07T01:00:00Z' }
    expect(readsLinkFirst(read, 'specify', true)).toBe(false)
    expect(readsLinkFirst({ ...read, links: [...read.links, { url: 'https://claude.ai/design/p/new', kind: 'canvas' as const, addedAt: '2026-12-07T02:00:00Z', sentAt: null }] }, 'specify', true)).toBe(true)
  })

  it('does not try a read again for a ticket after one failed, until a new canvas link is added', () => {
    const failed = { ...base, kind: 'ticket' as const, links: [{ ...base.links[0], addedAt: '2026-12-07T00:00:00Z' }], messages: [{ role: 'claude' as const, text: 'no access', at: '2026-12-07T01:00:00Z', step: 'design' as const, failed: true }] }
    expect(readsLinkFirst(failed, 'specify', true)).toBe(false)
    expect(readsLinkFirst({ ...failed, links: [...failed.links, { url: 'https://claude.ai/design/p/new', kind: 'canvas' as const, addedAt: '2026-12-07T02:00:00Z', sentAt: null }] }, 'specify', true)).toBe(true)
  })

  it('lets a ticket answer, chat and build without waiting for the read', () => {
    const ticket = { ...base, kind: 'ticket' as const }
    expect(readsLinkFirst(ticket, 'answer', true)).toBe(false)
    expect(readsLinkFirst(ticket, 'ask', true)).toBe(false)
    expect(readsLinkFirst({ ...ticket, launch: { mode: 'herdr', parallel: 2, started: [], at: '' } }, 'plan', true)).toBe(false)
    expect(readsLinkFirst(ticket, 'plan', false)).toBe(false)
  })
})

describe('afterDesignRead', () => {
  const ticket = emptyWork('w-1', 'ticket', 'homebox', '2026-12-07T00:00:00Z')
  const understood = { ...ticket, understand: { summary: 'x', parts: [], edgeCases: [], unclear: [] } }

  it('goes on with the step that waited for the read, and never asks for the read again', () => {
    expect(afterDesignRead(ticket, { thenUnderstand: true }, true)).toEqual({ step: 'understand', designTried: true })
    expect(afterDesignRead(ticket, { then: { step: 'understand', guided: true } }, false)).toEqual({ step: 'understand', guided: true, designTried: true })
    expect(afterDesignRead({ ...ticket, kind: 'task' }, { then: { step: 'task-plan', thenRun: true } }, true)).toEqual({ step: 'task-plan', thenRun: true, designTried: true })
    expect(afterDesignRead(ticket, {}, true)).toBeNull()
  })

  it('reads the ticket again when the design was read after Understand, so it names the boards', () => {
    expect(afterDesignRead(understood, { then: { step: 'plan', guided: true, context: 'x' } }, true)).toEqual({ step: 'understand', guided: true, designTried: true })
    expect(afterDesignRead(understood, {}, true)).toEqual({ step: 'understand', designTried: true })
  })

  it('does not read again after a failed read, for the lead who asked for it, or once the build started', () => {
    expect(afterDesignRead(understood, { then: { step: 'plan' } }, false)).toEqual({ step: 'plan', designTried: true })
    expect(afterDesignRead(understood, { then: { step: 'ask', text: 'go on' } }, true)).toEqual({ step: 'ask', text: 'go on', designTried: true })
    expect(afterDesignRead({ ...understood, launch: { mode: 'herdr', parallel: 2, started: [], at: '' } }, {}, true)).toBeNull()
  })
})

describe('staleAfterDesign', () => {
  const said = (step: 'specify' | 'plan', at: string, failed = false) => ({ role: 'claude' as const, text: '', at, step, ...(failed ? { failed } : {}) })
  const specified = { ...emptyWork('w-1', 'ticket', 'homebox', '2026-12-07T00:00:00Z'), specDir: 'go/specs/x', designReadAt: '2026-12-07T15:14:00Z', messages: [said('specify', '2026-12-07T11:30:00Z')] }

  it('says the spec, or the spec and the plan, were written before the design was read', () => {
    expect(staleAfterDesign(specified)).toBe('spec')
    expect(staleAfterDesign({ ...specified, messages: [...specified.messages, said('plan', '2026-12-07T14:56:00Z')] })).toBe('plan')
  })

  it('is quiet once you updated or kept the spec, when the spec came after the read, and once the build started', () => {
    expect(staleAfterDesign({ ...specified, specSyncedAt: '2026-12-07T16:00:00Z' })).toBeNull()
    expect(staleAfterDesign({ ...specified, messages: [said('specify', '2026-12-07T16:00:00Z')] })).toBeNull()
    expect(staleAfterDesign({ ...specified, messages: [said('specify', '2026-12-07T11:30:00Z', true)] })).toBeNull()
    expect(staleAfterDesign({ ...specified, designReadAt: null })).toBeNull()
    expect(staleAfterDesign({ ...specified, launch: { mode: 'herdr', parallel: 2, started: [], at: '' } })).toBeNull()
  })
})
