import { describe, expect, it } from 'vitest'
import type { HubProject } from './hub'
import { drawerProjects, isFinished, splitProjects } from './hubFold'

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

describe('finished projects leave the drawer too', () => {
  const named = (ticket: string, parentStateType: string) => ({ ticket, tickets: [{ id: ticket, stateType: parentStateType }], prs: [] }) as never as HubProject

  it('drops finished projects and keeps the order of the rest', () => {
    const a = named('ANCR-1', 'started')
    const b = named('ANCR-2', 'completed')
    const c = named('ANCR-3', 'backlog')
    expect(drawerProjects([a, b, c], null)).toEqual([a, c])
  })

  it('keeps a finished project while you are looking at it', () => {
    const a = named('ANCR-1', 'started')
    const b = named('ANCR-2', 'completed')
    expect(drawerProjects([a, b], 'ANCR-2')).toEqual([a, b])
  })
})
