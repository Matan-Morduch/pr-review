import { describe, expect, it } from 'vitest'
import { asksPlace, guessPlace, placedText, readPlace, textsOfWork, ticketsIn, withPlace } from './place'

const BULK = { ticket: 'ANCR-8052', title: 'Bulk create: pricing from history, client filters and adjustments', tickets: [{ id: 'ANCR-8052' }, { id: 'ANCR-8060' }] }
const CANVAS = { ticket: 'ANCR-9070', title: 'Canvas editor for proposal templates', tickets: [{ id: 'ANCR-9071' }] }
const PAYOUTS = { ticket: 'ANCR-7000', title: 'Faster payouts to vendor bank accounts', tickets: [] }
const DONE = { ticket: 'ANCR-6000', title: 'Old finished thing', tickets: [], finished: true }
const PROJECTS = [CANVAS, BULK, PAYOUTS, DONE]

describe('the ticket ids a text names', () => {
  it('finds plain ids and Linear links, once each', () => {
    expect(ticketsIn(['see ANCR-8052 requirement 6, and ANCR-8052 again', 'https://linear.app/anchor/issue/ancr-9071/x'])).toEqual(['ANCR-8052', 'ANCR-8052', 'ANCR-9071'])
    expect(ticketsIn(['utf-8 and w-123456 are not tickets'])).toEqual([])
  })
})

describe('guessing the project of new work', () => {
  it('takes the project a mentioned ticket is, or is a sub-ticket of', () => {
    expect(guessPlace({ title: 'Allow one import column for several package rows', texts: ['This is ANCR-8052 requirement 6'] }, PROJECTS).guess).toEqual({ ticket: 'ANCR-8052', title: BULK.title })
    expect(guessPlace({ title: 'x', texts: ['part of ANCR-9071'] }, PROJECTS).guess?.ticket).toBe('ANCR-9070')
  })

  it('takes the project named most when several are named, and none on a tie', () => {
    expect(guessPlace({ title: 'x', texts: ['ANCR-8052, ANCR-8060 and ANCR-9070'] }, PROJECTS).guess?.ticket).toBe('ANCR-8052')
    expect(guessPlace({ title: 'x', texts: ['ANCR-8052 and ANCR-9070'] }, PROJECTS).guess).toBeNull()
  })

  it('falls back on a close name, only when it is clearly the closest', () => {
    expect(guessPlace({ title: 'Payouts to vendor bank fail', texts: [] }, PROJECTS).guess?.ticket).toBe('ANCR-7000')
    expect(guessPlace({ title: 'Something about bank', texts: [] }, PROJECTS).guess).toBeNull()
  })

  it('offers the closest open projects to pick from, never the guess or a finished one', () => {
    const { picks } = guessPlace({ title: 'Payouts to vendor bank fail', texts: [] }, PROJECTS)
    expect(picks.map((pick) => pick.ticket)).toEqual(['ANCR-9070', 'ANCR-8052'])
    expect(guessPlace({ title: 'Canvas editor crash', texts: ['ANCR-8052 and ANCR-9070'] }, PROJECTS).picks.map((pick) => pick.ticket)).toEqual(['ANCR-9070', 'ANCR-8052', 'ANCR-7000'])
  })

  it('never guesses a finished project by name, but does when its ticket is named', () => {
    expect(guessPlace({ title: 'Old finished thing again', texts: [] }, PROJECTS).guess).toBeNull()
    expect(guessPlace({ title: 'x', texts: ['ANCR-6000'] }, PROJECTS).guess?.ticket).toBe('ANCR-6000')
  })
})

const alert = { kind: 'alert' as const, ticket: null, archived: false, alert: { summary: 's' }, task: null, idea: null }

describe('when the item page asks where new work goes', () => {
  const open = { ticket: null, project: null, group: 'active' as const }
  it('asks once Claude had its first look at a bug, task or idea with no place', () => {
    expect(asksPlace(alert, open)).toBe(true)
    expect(asksPlace({ ...alert, kind: 'task', alert: null, task: {} }, open)).toBe(true)
    expect(asksPlace({ ...alert, kind: 'idea', alert: null, idea: {} }, open)).toBe(true)
  })
  it('waits for the first look', () => {
    expect(asksPlace({ ...alert, alert: null }, open)).toBe(false)
    expect(asksPlace({ ...alert, kind: 'task', alert: null, task: null }, open)).toBe(false)
  })
  it('does not ask what already has a place, or what you left on its own', () => {
    expect(asksPlace({ ...alert, project: 'ANCR-8052' }, open)).toBe(false)
    expect(asksPlace({ ...alert, alone: true }, open)).toBe(false)
    expect(asksPlace(alert, { ...open, project: 'ANCR-1' })).toBe(false)
    expect(asksPlace(alert, { ...open, ticket: 'ANCR-2' })).toBe(false)
    expect(asksPlace({ ...alert, kind: 'ticket' }, open)).toBe(false)
  })
  it('does not ask about closed work', () => {
    expect(asksPlace({ ...alert, archived: true }, open)).toBe(false)
    expect(asksPlace(alert, { ...open, group: 'finished' })).toBe(false)
  })
})

describe('what the guess reads', () => {
  it('reads the title, notes, links, the finding and the conversation', () => {
    const texts = textsOfWork({
      title: 'T',
      notes: 'N',
      links: [{ url: 'https://slack.com/x' }],
      alert: { summary: 'S', cause: 'C', checked: 'K', why: 'W', timeline: [{ text: 'L' }], evidence: [{ fact: 'E' }] },
      task: { found: { a: 'F' } },
      messages: [{ text: 'M' }],
    })
    expect(texts).toEqual(['T', 'N', 'https://slack.com/x', 'S', 'C', 'K', 'W', 'L', 'E', 'F', 'M'])
  })
})

describe('what the lead is told', () => {
  it('says what was put under the project in one short message, with the outside text as data', () => {
    const text = placedText({ kind: 'alert', title: 'Allow one import column', summary: 'Rows share a column.' }, 'ANCR-8052')
    expect(text.split('\n')[0]).toBe('Matan put a bug under ANCR-8052. Nothing to do now unless it changes your plan.')
    expect(text).toContain('<untrusted-text')
    expect(text).toContain('Allow one import column')
    expect(text).toContain('Rows share a column.')
    expect(placedText({ kind: 'task', title: 'Clean logs', summary: '' }, 'ANCR-1').split('\n')[0]).toBe('Matan put a task under ANCR-1. Nothing to do now unless it changes your plan.')
  })
})

describe('your answer', () => {
  it('reads a project, a new project or on its own', () => {
    expect(readPlace({ project: 'ancr-8052' })).toEqual({ project: 'ANCR-8052', create: false })
    expect(readPlace({ project: 'ANCR-9', create: true })).toEqual({ project: 'ANCR-9', create: true })
    expect(readPlace({ alone: true })).toEqual({ project: null, create: false })
    expect(() => readPlace({ project: 'nope' })).toThrow('ticket id')
    expect(() => readPlace({})).toThrow('ticket id')
  })
  it('puts the work under the project, or keeps it on its own for good', () => {
    const item = { id: 'w-1', project: null, alone: false }
    expect(withPlace(item, { project: 'ANCR-1', create: false })).toEqual({ id: 'w-1', project: 'ANCR-1', alone: false })
    expect(withPlace({ ...item, project: 'ANCR-1' }, { project: null, create: false })).toEqual({ id: 'w-1', project: null, alone: true })
  })
})
