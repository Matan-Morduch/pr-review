import { describe, expect, it } from 'vitest'
import { growthText, grownTasks, ticketOfTask } from './grown'

const task = (over: Partial<{ id: string; kind: string; ticket: string | null; title: string; group: string }>) => ({ id: 'work:w-1', kind: 'task', ticket: null, title: 'ANCR-9070 Turn the 15 canvas bugs into tickets', group: 'active', ...over })

describe('a task that grew into a project', () => {
  it('names its ticket in its title', () => {
    expect(ticketOfTask(task({}))).toBe('ANCR-9070')
    expect(ticketOfTask(task({ title: 'Clean the logs' }))).toBeNull()
    expect(ticketOfTask(task({ kind: 'feature' }))).toBeNull()
    expect(ticketOfTask(task({ ticket: 'ANCR-1' }))).toBeNull()
  })
  it('is found for a ticket you do not track yet, and only while it is open', () => {
    const untracked = new Set(['ANCR-9070'])
    expect([...grownTasks([task({})], untracked)]).toEqual([['ANCR-9070', 'work:w-1']])
    expect(grownTasks([task({ group: 'archived' })], untracked).size).toBe(0)
    expect(grownTasks([task({ title: 'ANCR-1 other' })], untracked).size).toBe(0)
  })
  it('says how big it got', () => {
    expect(growthText({ tickets: 13, prs: 11 })).toBe('13 sub-tickets · 11 PRs')
    expect(growthText({ tickets: 1, prs: 1 })).toBe('1 sub-ticket · 1 PR')
    expect(growthText({ tickets: 0, prs: 2 })).toBe('2 PRs')
  })
})
