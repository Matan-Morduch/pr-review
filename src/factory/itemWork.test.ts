import { describe, expect, it } from 'vitest'
import { emptyWork, type Question, type WorkItem } from '../work/work'
import type { WorkFacts } from './itemWorld'
import { buildingSlices, freeSlots, nextStepOf, stageOfWork, startableSlices, workCandidate } from './itemWork'
import { atOnceOf } from '../work/work'
import { approvePlan, filePrintsOf, markPart, openReview, REVIEW_PARTS } from '../work/planReview'

const AT = '2026-12-16T12:00:00.000Z'
const facts = (over: Partial<WorkFacts>): WorkFacts => ({ ...emptyWork('w-1', 'ticket', 'homebox', AT), ticket: 'ANCR-1', understand: { summary: 's', parts: [], edgeCases: [], unclear: [] }, specDir: 'specs/x', started: true, running: false, teamRunning: false, machineName: 'homebox', sessionsOpening: [], ...over })
const card = (id: string): Question => ({ id, question: `${id}?`, why: '', options: [{ key: '1', label: 'a', detail: '' }], recommended: '1', evidence: '', board: null })
const sent = (id: string) => ({ id, choice: '1', own: null, at: AT, sentAt: AT })
const canvas: WorkItem['links'][number] = { url: 'https://claude.ai/artifact/x', kind: 'canvas', addedAt: AT, sentAt: null }

describe('the next move of a feature', () => {
  it('asks for the one new card while the answered ones are written in', () => {
    const next = workCandidate(facts({ questions: [card('q1'), card('q2')], answers: [sent('q1')] }))
    expect(next).toMatchObject({ what: 'settle 1 question', action: { do: 'answer' } })
  })

  it('moves on to the plan once every answer is written into the spec', () => {
    const next = workCandidate(facts({ questions: [card('q1'), card('q2')], answers: [sent('q1'), sent('q2')] }))
    expect(next).toMatchObject({ what: 'go on: write the plan and check it', action: { do: 'continue', data: { step: 'plan' } } })
  })

  it('says Claude has not read the design when nothing more urgent waits', () => {
    const next = workCandidate(facts({ links: [canvas] }))
    expect(next).toMatchObject({ who: 'you', what: 'let Claude read the design', sub: "Claude has not read the design yet", action: { label: 'Read it now', do: 'read-design' } })
  })

  it('keeps the cards first, with reading the design one click away', () => {
    const next = workCandidate(facts({ links: [canvas], questions: [card('q1')] }))
    expect(next).toMatchObject({ what: 'settle 1 question', more: [{ label: 'Read the design', do: 'read-design' }] })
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
    expect(next).toMatchObject({ who: 'you', what: 'update the spec', sub: 'The design was read after the spec, so they may not match it', action: { label: 'Update the spec', do: 'sync-spec' }, more: [{ do: 'keep-spec' }] })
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
    expect(next).toMatchObject({ what: 'answer 1 open check before building', more: [{ do: 'read-design' }] })
  })
})

describe('the plan review before the build', () => {
  const slice = (id: string) => ({ id, title: `Slice ${id}`, lane: 'go', dependsOn: [], tasks: 1, summary: '' })
  const SLICES = [slice('S1'), slice('S2')]
  const split = facts({ slices: SLICES, audits: [{ name: 'a', status: 'pass', note: '' }], planPrints: filePrintsOf({ spec: 's', plan: 'p', tasks: 't', split: 'w' }, AT) })
  const good = REVIEW_PARTS.reduce((item, part) => markPart(item, part, AT), split)

  it('asks you to review the plan once it is split, and offers no build yet', () => {
    expect(workCandidate(split)).toMatchObject({ who: 'you', stage: 'plan', what: 'review the plan', sub: '0 of 4 reviewed · the build starts after you approve it', action: { label: 'Review the plan', do: 'review-plan' } })
  })

  it('asks for the approval once every part looks good', () => {
    expect(workCandidate(good)).toMatchObject({ what: 'approve the plan', action: { label: 'Approve and build', do: 'approve-build' } })
  })

  it('offers the build once you approved it', () => {
    expect(workCandidate(approvePlan(good, AT))).toMatchObject({ stage: 'plan', what: 'start the build', action: { label: 'Build 2 parts', do: 'build' } })
  })

  it('says the build starts by itself while the app starts it, not that you must', () => {
    expect(workCandidate({ ...approvePlan(good, AT), buildStarting: true })).toMatchObject({ who: 'app', stage: 'build', what: 'build', sub: 'on homebox' })
  })

  it('leaves a build that started before reviews alone, and stops its next slices once you open a review', () => {
    const launched = { ...split, guided: true, launch: { mode: 'herdr' as const, parallel: 2, started: ['S1'], at: AT } }
    expect(workCandidate(launched)).toBeNull()
    expect(startableSlices({ ...launched, buildMarks: { S1: { state: 'done', pr: 1, note: '' } } })).toEqual(['S2'])
    const opened = openReview(launched, AT)
    expect(workCandidate(opened)).toMatchObject({ what: 'review the plan', stage: 'build', sub: '0 of 4 reviewed · no new part starts until you approve; parts that started go on' })
    expect(startableSlices({ ...opened, buildMarks: { S1: { state: 'done', pr: 1, note: '' } } })).toEqual([])
  })
})

describe('the phase of a feature', () => {
  const slices = [{ id: 'S1', title: '', lane: 'go', dependsOn: [], tasks: 1, summary: '' }]
  it('is Plan while it plans and splits, before a line of code', () => {
    expect(stageOfWork(facts({ step: { name: 'plan', status: 'running', startedAt: AT, finishedAt: null, error: null } }))).toBe('plan')
    expect(stageOfWork(facts({ audits: [{ name: 'a', status: 'pass', note: '' }] }))).toBe('plan')
    expect(stageOfWork(facts({ slices }))).toBe('plan')
  })
  it('is Build only once the build started', () => {
    expect(stageOfWork(facts({ slices, launch: { mode: 'herdr', parallel: 2, started: ['S1'], at: AT } }))).toBe('build')
  })
  it('is Decide with the spec and its questions', () => {
    expect(stageOfWork(facts({}))).toBe('decide')
  })
})

describe('slots and slices nobody builds', () => {
  const slice = (id: string, dependsOn: string[] = []) => ({ id, title: id, lane: 'go', dependsOn, tasks: 1, summary: '' })
  const at = '2026-12-17T11:57:00.000Z'
  const now = Date.parse(at) + 60 * 60_000
  const session = (id: string, error?: string) => ({ name: `ancr-1-${id.toLowerCase()}`, machine: 'homebox', branch: `b-${id}`, at, ...(error ? { error } : {}) })
  const build = facts({
    guided: true,
    slices: [slice('S1'), slice('S2', ['S1']), slice('S6', ['S1']), slice('S8', ['S1']), slice('S3', ['S2'])],
    launch: { mode: 'herdr', parallel: 2, started: ['S1', 'S2', 'S6', 'S8'], at },
    sessions: [session('S1'), session('S2'), session('S6')],
    buildMarks: { S1: { state: 'done', pr: 15306, note: '' } },
  })

  it('counts slices with an open session and no pull request as holding a slot', () => {
    expect(buildingSlices(build)).toEqual(['S2', 'S6'])
    expect(freeSlots(build, 2, 9)).toBe(0)
    expect(freeSlots(build, 3, 9)).toBe(1)
    expect(freeSlots(build, 'fit', 4)).toBe(4)
  })

  it('starts again a slice counted as started that never got a session, once the lead is done and a while has passed', () => {
    expect(startableSlices(build, now)).toEqual(['S8'])
    expect(startableSlices(build, Date.parse(at) + 60_000)).toEqual([])
    expect(startableSlices({ ...build, running: true }, now)).toEqual([])
    expect(startableSlices({ ...build, sessionsOpening: ['ancr-1-s8'] }, now)).toEqual([])
    expect(startableSlices({ ...build, launch: { ...build.launch!, autoStarts: { S8: 5 } } }, now)).toEqual([])
  })

  it('a slice whose session failed for another reason waits for you, as before', () => {
    expect(startableSlices({ ...build, sessions: [...build.sessions!, session('S8', 'herdr is not installed')] }, now)).toEqual([])
  })

  it('reads the slices-at-once choice, keeping a fallback for nonsense', () => {
    expect(atOnceOf('fit')).toBe('fit')
    expect(atOnceOf(3)).toBe(3)
    expect(atOnceOf('5')).toBe(5)
    expect(atOnceOf(undefined, 2)).toBe(2)
    expect(atOnceOf(40, 'fit')).toBe('fit')
  })
})
