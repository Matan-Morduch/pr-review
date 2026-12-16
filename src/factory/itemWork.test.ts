import { describe, expect, it } from 'vitest'
import { emptyWork, type Question, type WorkItem } from '../work/work'
import type { WorkFacts } from './itemWorld'
import { nextStepOf, workCandidate } from './itemWork'

const AT = '2026-12-16T12:00:00.000Z'
const facts = (over: Partial<WorkFacts>): WorkFacts => ({ ...emptyWork('w-1', 'ticket', 'homebox', AT), ticket: 'ANCR-1', understand: { summary: 's', parts: [], edgeCases: [], unclear: [] }, specDir: 'specs/x', started: true, running: false, teamRunning: false, machineName: 'homebox', sessionsOpening: [], ...over })
const card = (id: string): Question => ({ id, question: `${id}?`, why: '', options: [{ key: '1', label: 'a', detail: '' }], recommended: '1', evidence: '', board: null })
const sent = (id: string) => ({ id, choice: '1', own: null, at: AT, sentAt: AT })
const canvas: WorkItem['links'][number] = { url: 'https://claude.ai/artifact/x', kind: 'canvas', addedAt: AT, sentAt: null }

describe('the next move of a feature', () => {
  it('asks for the one new card while the answered ones are written in', () => {
    const next = workCandidate(facts({ questions: [card('q1'), card('q2')], answers: [sent('q1')] }))
    expect(next).toMatchObject({ what: 'answer 1 decision card', action: { do: 'answer' } })
  })

  it('moves on to the plan once every answer is written into the spec', () => {
    const next = workCandidate(facts({ questions: [card('q1'), card('q2')], answers: [sent('q1'), sent('q2')] }))
    expect(next).toMatchObject({ what: 'go on: write the plan and audit it', action: { do: 'continue', data: { step: 'plan' } } })
  })

  it('says Claude has not read the design when nothing more urgent waits', () => {
    const next = workCandidate(facts({ links: [canvas] }))
    expect(next).toMatchObject({ who: 'you', what: 'let Claude read the design', sub: "Claude hasn't read the design yet", action: { label: 'Read it now', do: 'read-design' } })
  })

  it('keeps the cards first, with reading the design one click away', () => {
    const next = workCandidate(facts({ links: [canvas], questions: [card('q1')] }))
    expect(next).toMatchObject({ what: 'answer 1 decision card', more: [{ label: 'Read the design', do: 'read-design' }] })
  })

  it('says nothing of the design once it was read, or after the build started', () => {
    expect(workCandidate(facts({ links: [canvas], designReadAt: AT }))?.action?.do).toBe('continue')
    expect(workCandidate(facts({ links: [canvas], slices: [{ id: 'S1', title: '', lane: 'go', dependsOn: [], tasks: 1, summary: '' }], launch: { mode: 'herdr', parallel: 2, started: [], at: AT } }))).toBeNull()
  })

  it('shows the design being read on the team machine as running', () => {
    const next = workCandidate(facts({ links: [canvas], teamRunning: true, step: { name: 'design', status: 'running', startedAt: AT, finishedAt: null, error: null } }))
    expect(next).toMatchObject({ who: 'app', what: 'read the design', sub: 'on the team machine', action: { do: 'watch' } })
  })
})

describe('a design read after the spec', () => {
  const BEFORE = '2026-12-16T11:30:00.000Z'
  const said = (step: 'specify' | 'plan') => ({ role: 'claude' as const, text: '', at: BEFORE, step })

  it('asks you to update the spec before anything else goes on', () => {
    const next = workCandidate(facts({ links: [canvas], designReadAt: AT, messages: [said('specify')], questions: [card('q1')] }))
    expect(next).toMatchObject({ who: 'you', what: 'update the spec', sub: 'The design was read after the spec — update the spec', action: { label: 'Update the spec', do: 'sync-spec' }, more: [{ do: 'keep-spec' }] })
  })

  it('names the plan too when it was written before the read, and stops the planning steps going on by themselves', () => {
    const item = facts({ links: [canvas], designReadAt: AT, messages: [said('specify'), said('plan')], audits: [{ name: 'a', status: 'pass', note: '' }] })
    expect(workCandidate(item)).toMatchObject({ what: 'update the spec and the plan', action: { label: 'Update the spec and plan' } })
    expect(nextStepOf(item)).toBeNull()
    expect(nextStepOf({ ...item, specSyncedAt: AT })).toBe('split')
  })
})

describe('the design next to an open audit', () => {
  it('keeps the audit first, with reading the design one click away', () => {
    const next = workCandidate(facts({ links: [canvas], slices: [{ id: 'S1', title: '', lane: 'go', dependsOn: [], tasks: 1, summary: '' }], audits: [{ name: 'a', status: 'needs-you', note: 'n' }] }))
    expect(next).toMatchObject({ what: 'settle 1 audit', more: [{ do: 'read-design' }] })
  })
})
