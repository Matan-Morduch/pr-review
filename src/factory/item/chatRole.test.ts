import { describe, expect, it } from 'vitest'
import { chatRole } from './chatRole'

describe('who the chat on an item page is with', () => {
  it('is about the whole project before the split too, because the same session leads the build after it', () => {
    expect(chatRole({ via: 'work', bug: null, project: 'ANCR-2713' }, 'ticket', 'ANCR-2713')).toEqual({ project: true, title: 'Claude’s conversation about the whole project ANCR-2713. Claude also builds from here.' })
    expect(chatRole({ via: 'lead', bug: null, project: 'ANCR-5737' }, 'ticket', 'ANCR-5737')).toEqual({ project: true, title: 'Claude’s conversation about the whole project ANCR-5737' })
    expect(chatRole({ via: 'project', bug: null, project: 'ANCR-1' }, null, null)).toEqual({ project: true, title: 'Claude’s conversation about the whole project ANCR-1' })
  })

  it('keeps Claude for a task, an idea, an alert and a bug', () => {
    expect(chatRole({ via: 'work', bug: null, project: null }, 'task', null)).toEqual({ project: false, title: 'Claude' })
    expect(chatRole({ via: 'work', bug: null, project: null }, 'idea', null)).toEqual({ project: false, title: 'Claude' })
    expect(chatRole({ via: 'bug', bug: 'ANCR-9', project: 'ANCR-1' }, null, 'ANCR-9')).toEqual({ project: false, title: 'Claude’s conversation about ANCR-9' })
    expect(chatRole({ via: 'bug', bug: 'Totals are off', project: 'ANCR-1' }, null, null)).toEqual({ project: false, title: 'Claude answers only, and changes nothing' })
  })
})
