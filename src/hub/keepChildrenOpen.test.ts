import { describe, expect, it } from 'vitest'
import { closesState, childrenToReopen, openChildren } from './keepChildrenOpen'

const child = (identifier: string, type: string, stateId = `${identifier}-state`, name = type) => ({ id: `id-${identifier}`, identifier, state: { id: stateId, name, type } })

describe('keeping sub-tickets open when their parent closes', () => {
  it('knows which Linear state types close a ticket', () => {
    expect(['completed', 'canceled', 'started', 'unstarted', 'backlog', 'triage'].map(closesState)).toEqual([true, true, false, false, false, false])
  })

  it('remembers only the sub-tickets that are still open', () => {
    const before = [child('ANCR-1', 'started'), child('ANCR-2', 'completed'), child('ANCR-3', 'canceled'), child('ANCR-4', 'backlog')]
    expect(openChildren(before).map((entry) => entry.identifier)).toEqual(['ANCR-1', 'ANCR-4'])
  })

  it('reopens a sub-ticket Linear closed, back to the state it had', () => {
    const before = openChildren([child('ANCR-9056', 'started', 'failed-qa', 'Failed QA'), child('ANCR-9057', 'unstarted', 'todo', 'To Do')])
    const after = [child('ANCR-9056', 'completed', 'done', 'Done'), child('ANCR-9057', 'unstarted', 'todo', 'To Do')]
    expect(childrenToReopen(before, after)).toEqual([{ id: 'id-ANCR-9056', identifier: 'ANCR-9056', stateId: 'failed-qa', stateName: 'Failed QA' }])
  })

  it('leaves a sub-ticket alone when it was not open before', () => {
    const after = [child('ANCR-2', 'completed')]
    expect(childrenToReopen([], after)).toEqual([])
  })
})
