import { describe, expect, it } from 'vitest'
import { isFinished, splitProjects } from './hubFold'

const project = (parentStateType: string, states: ('open' | 'merged' | 'closed')[] = ['merged']) =>
  ({ ticket: 'ANCR-1', tickets: [{ id: 'ANCR-2', stateType: 'completed' }, { id: 'ANCR-1', stateType: parentStateType }], prs: states.map((state) => ({ state })) }) as never

describe('finished projects fold away on the hub', () => {
  it('a project is finished only when its parent ticket is done in Linear', () => {
    expect(isFinished(project('completed'))).toBe(true)
    expect(isFinished(project('started'))).toBe(false)
    expect(isFinished(project('unstarted', ['merged', 'closed']))).toBe(false)
    expect(isFinished(project('canceled'))).toBe(false)
  })

  it('a project whose parent ticket Linear did not return stays in progress', () => {
    expect(isFinished({ ticket: 'ANCR-1', tickets: [], prs: [] } as never)).toBe(false)
  })

  it('keeps the order within each list', () => {
    const a = project('started')
    const b = project('completed')
    const c = project('backlog')
    expect(splitProjects([a, b, c])).toEqual({ active: [a, c], finished: [b] })
  })
})
