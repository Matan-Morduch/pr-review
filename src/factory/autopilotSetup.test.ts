import { describe, expect, it } from 'vitest'
import { newLevels } from './autopilot'
import { answersOf, chosenOf, cleanAnswers, firstAnswers, inheritedFrom, questionsOf, settledLevels, unanswered, withAnswers } from './autopilotSetup'

describe('the questions at the start', () => {
  it('asks a project about the dev test, new bugs, checks on demo and fix PRs', () => {
    expect(questionsOf('project').map((question) => question.action)).toEqual(['feature-check', 'investigate', 'check-demo', 'fix'])
    expect(questionsOf('project')[0].text).toBe('Dev test the whole feature on demo when all its PRs are merged?')
  })

  it('asks a bug only about its own fix', () => {
    expect(questionsOf('bug').map((question) => question.action)).toEqual(['fix', 'check-demo'])
  })

  it('asks a task nothing: Autopilot does nothing by itself on one', () => {
    expect(questionsOf('task')).toEqual([])
  })

  it('never offers moving a ticket in Linear, merging or running commands', () => {
    const asked = (['project', 'bug', 'task'] as const).flatMap((kind) => questionsOf(kind).map((question) => question.action))
    expect(asked.filter((action) => ['move', 'merge', 'run-command'].includes(action))).toEqual([])
  })

  it('starts every answer at Ask me', () => {
    expect(firstAnswers('project')).toEqual({ 'feature-check': 'ask', investigate: 'ask', 'check-demo': 'ask', fix: 'ask' })
    expect(firstAnswers('task')).toEqual({})
  })

  it('keeps only answers to the questions of that kind, at levels the row allows', () => {
    expect(cleanAnswers('bug', { fix: 'self', 'check-demo': 'maybe', 'feature-check': 'self', merge: 'self' })).toEqual({ fix: 'self' })
    expect(cleanAnswers('project', null)).toEqual({})
  })

  it('reads your usual answers over the first ones, ignoring rows the kind does not ask', () => {
    expect(answersOf('bug', { fix: 'never', investigate: 'self' })).toEqual({ fix: 'never', 'check-demo': 'ask' })
    expect(answersOf('bug', undefined)).toEqual(firstAnswers('bug'))
  })
})

describe('the whole-feature dev test row', () => {
  it('asks by default now', () => {
    expect(newLevels()['feature-check']).toBe('ask')
  })

  it('reads a project that never chose it as Ask me, even when By itself was filled in for it', () => {
    expect(settledLevels({ levels: {} })['feature-check']).toBe('ask')
    expect(settledLevels({ levels: { 'feature-check': 'self' } })['feature-check']).toBe('ask')
    expect(settledLevels({ levels: { 'feature-check': 'self' }, chosen: [] })['feature-check']).toBe('ask')
  })

  it('keeps what you chose', () => {
    expect(settledLevels({ levels: { 'feature-check': 'self' }, chosen: ['feature-check'] })['feature-check']).toBe('self')
    expect(settledLevels({ levels: { 'feature-check': 'never' } })['feature-check']).toBe('never')
    expect(settledLevels({ levels: { 'feature-check': 'ask', fix: 'self' } })).toMatchObject({ 'feature-check': 'ask', fix: 'self' })
  })

  it('leaves the other rows as they were stored', () => {
    expect(settledLevels({ levels: { investigate: 'never', move: 'self' } })).toMatchObject({ investigate: 'never', move: 'self', 'check-demo': 'self' })
  })

  it('counts Ask me or Never stored before the choice was kept as yours, but By itself as filled in', () => {
    expect(chosenOf({ levels: { 'feature-check': 'never' } })).toEqual(['feature-check'])
    expect(chosenOf({ levels: { 'feature-check': 'ask' } })).toEqual(['feature-check'])
    expect(chosenOf({ levels: { 'feature-check': 'self' } })).toEqual([])
    expect(chosenOf({ levels: { 'feature-check': 'ask' }, chosen: [] })).toEqual([])
    expect(chosenOf({ levels: {}, chosen: ['fix', 'nonsense'] })).toEqual(['fix'])
  })

  it('asks once on the project page until you chose', () => {
    expect(unanswered({ levels: { 'feature-check': 'self' } })).toEqual(['feature-check'])
    expect(unanswered({ levels: {}, chosen: ['fix'] })).toEqual(['feature-check'])
    expect(unanswered({ levels: { 'feature-check': 'never' } })).toEqual([])
    expect(unanswered({ levels: { 'feature-check': 'self' }, chosen: ['feature-check'] })).toEqual([])
  })
})

describe('answers become the table', () => {
  it('sets the answered rows and counts them as chosen', () => {
    const next = withAnswers({ levels: newLevels(), chosen: ['fix'] }, { 'feature-check': 'self', investigate: 'never' })
    expect(next.levels).toMatchObject({ 'feature-check': 'self', investigate: 'never', fix: 'ask' })
    expect(next.chosen).toEqual(['fix', 'feature-check', 'investigate'])
    expect(settledLevels(next)['feature-check']).toBe('self')
  })

  it('keeps an older project’s own Ask me or Never as chosen when it gets its first answers', () => {
    expect(withAnswers({ levels: { ...newLevels(), 'feature-check': 'never' } }, { fix: 'self' }).chosen).toEqual(['feature-check', 'fix'])
  })
})

describe('a ticket inside a project you track', () => {
  const projects = [{ ticket: 'ANCR-1', title: 'Billing', tickets: [{ id: 'ANCR-2' }] }]

  it('uses that project’s Autopilot, so it is not asked', () => {
    expect(inheritedFrom(projects, 'ANCR-2')).toEqual({ ticket: 'ANCR-1', title: 'Billing' })
  })

  it('is asked when it is the project itself or no tracked project lists it', () => {
    expect(inheritedFrom(projects, 'ANCR-1')).toBeNull()
    expect(inheritedFrom(projects, 'ANCR-3')).toBeNull()
    expect(inheritedFrom(projects, null)).toBeNull()
  })
})
