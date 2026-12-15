import { describe, expect, it } from 'vitest'
import { promoted } from './promote'

describe('making a task a project', () => {
  it('gives the task its ticket and keeps everything else', () => {
    expect(promoted({ kind: 'task', ticket: null, title: 'x', sessionId: 's' }, 'ancr-9070')).toEqual({ kind: 'task', ticket: 'ANCR-9070', title: 'x', sessionId: 's' })
  })
  it('is only for a task, and only with a ticket id', () => {
    expect(() => promoted({ kind: 'ticket', ticket: null }, 'ANCR-1')).toThrow('Only a task')
    expect(() => promoted({ kind: 'task', ticket: 'ANCR-2' }, 'ANCR-1')).toThrow('already')
    expect(() => promoted({ kind: 'task', ticket: null }, 'nope')).toThrow('ticket id')
  })
})
