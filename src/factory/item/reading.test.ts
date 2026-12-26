import { describe, expect, it } from 'vitest'
import type { WorkView } from '../../api'
import { hasDocs, planStepsOf, readingOf } from './reading'

const work = (over: Partial<WorkView>) => ({ kind: 'ticket', understand: null, design: [], check: null, specDir: null, alert: null, audits: [], slices: [], questions: [], launch: null, links: [], running: false, teamMachineName: null, ...over }) as unknown as WorkView
const understand = { summary: 'An invoice can be returned.', parts: [], edgeCases: [], unclear: [] }
const names = (ticket: string | null, view: WorkView | null) => readingOf(ticket, view).map((page) => page.label)

describe('what there is to read about an item', () => {
  it('is the ticket alone while Claude wrote nothing', () => {
    expect(names('ANCR-1', null)).toEqual(['Ticket'])
    expect(names(null, work({}))).toEqual([])
  })
  it('has every page the planning left', () => {
    expect(names('ANCR-1', work({ understand, design: [{ name: 'a', title: 'A', summary: '', file: 'a.html' }], specDir: 'specs/x', check: { status: 'differs', differences: [{ where: 'Title', spec: 'a', design: 'b', suggestion: '' }], at: '' } }))).toEqual(['Ticket', 'What Claude understood', 'Design · 1', 'spec.md', 'plan.md', 'tasks.md', 'work-split.md', 'Spec and design · 1 difference'])
  })
})

describe('planning steps you can ask for again', () => {
  const steps = (view: WorkView) => planStepsOf(view).map((step) => step.step)
  it('follow what is there', () => {
    expect(steps(work({}))).toEqual([])
    expect(steps(work({ understand }))).toEqual(['understand'])
    expect(steps(work({ understand, specDir: 'specs/x' }))).toEqual(['understand', 'clarify'])
    expect(steps(work({ understand, specDir: 'specs/x', audits: [{ name: 'a', status: 'pass', note: '' }] }))).toEqual(['understand', 'clarify', 'plan', 'split'])
  })
  it('end when the build starts, and are only for a feature', () => {
    expect(steps(work({ understand, launch: {} as WorkView['launch'] }))).toEqual([])
    expect(steps(work({ kind: 'idea', understand }))).toEqual([])
  })
  it('read the design again on the team machine when there is a canvas', () => {
    expect(planStepsOf(work({ understand, teamMachineName: 'anchor-mac', links: [{ url: 'u', kind: 'canvas', addedAt: '', sentAt: null }] }))[0]).toMatchObject({ step: 'design', extra: { thenUnderstand: true } })
  })
})

describe('whether an item has a Docs sheet', () => {
  it('has one with a ticket to read or a work with context', () => {
    expect(hasDocs('ANCR-1', null)).toBe(true)
    expect(hasDocs(null, work({}))).toBe(true)
  })
  it('has none for an alert without a ticket that nobody looked into', () => {
    expect(hasDocs(null, null)).toBe(false)
  })
})
