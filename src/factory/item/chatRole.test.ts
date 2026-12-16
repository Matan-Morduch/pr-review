import { describe, expect, it } from 'vitest'
import { chatRole } from './chatRole'

describe('who the chat on an item page is with', () => {
  it('calls the session of a ticket Lead before the split too, because the same session leads the build after it', () => {
    expect(chatRole({ via: 'work', bug: null, project: 'ANCR-2713' }, 'ticket', 'ANCR-2713')).toEqual({ role: 'Lead', title: 'Lead of ANCR-2713 · the same session leads the build once the work is split' })
    expect(chatRole({ via: 'lead', bug: null, project: 'ANCR-5737' }, 'ticket', 'ANCR-5737')).toEqual({ role: 'Lead', title: 'Claude · lead of ANCR-5737' })
    expect(chatRole({ via: 'project', bug: null, project: 'ANCR-1' }, null, null)).toEqual({ role: 'Lead', title: 'Claude · lead of ANCR-1' })
  })

  it('keeps Claude for a task, an idea, an alert and a bug', () => {
    expect(chatRole({ via: 'work', bug: null, project: null }, 'task', null)).toEqual({ role: 'Claude', title: 'Claude' })
    expect(chatRole({ via: 'work', bug: null, project: null }, 'idea', null)).toEqual({ role: 'Claude', title: 'Claude' })
    expect(chatRole({ via: 'bug', bug: 'ANCR-9', project: 'ANCR-1' }, null, 'ANCR-9')).toEqual({ role: 'Claude', title: 'Claude · session of ANCR-9' })
    expect(chatRole({ via: 'bug', bug: 'Totals are off', project: 'ANCR-1' }, null, null)).toEqual({ role: 'Claude', title: 'Claude · answers only, changes nothing' })
  })
})
