import { describe, expect, it } from 'vitest'
import type { HubProject } from './hub'
import { drawerGroups, drawerProjects, isFinished, projectWait, splitProjects } from './hubFold'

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

describe('projects whose open work is all with someone else wait in their own drawer group', () => {
  const ticket = (id: string, state: string, stateType: string, assignee: string | null) => ({ id, state, stateType, assignee })
  const of = (tickets: ReturnType<typeof ticket>[], prs: { state: string; author: string }[] = []) => ({ ticket: 'ANCR-1', tickets, prs }) as never as HubProject
  const viewer = 'Matan-Morduch'

  it('is yours while you have an open sub-ticket, and a failed QA counts as yours', () => {
    expect(projectWait(of([ticket('ANCR-1', 'In Progress', 'started', 'Matan Morduch'), ticket('ANCR-2', 'To Do', 'unstarted', 'Matan Morduch')]), viewer)).toBeNull()
    expect(projectWait(of([ticket('ANCR-1', 'Done', 'completed', 'Matan Morduch'), ticket('ANCR-2', 'Failed QA', 'started', 'Matan Morduch')]), viewer)).toBeNull()
  })

  it('waits when every open sub-ticket is with someone else or with QA, and says on whom', () => {
    const waiting = of([
      ticket('ANCR-1', 'In Progress', 'started', 'Matan Morduch'),
      ticket('ANCR-2', 'Failed QA', 'started', 'guy.w@sayanchor.com'),
      ticket('ANCR-3', 'Ready for QA', 'started', 'Matan Morduch'),
      ticket('ANCR-4', 'To Do', 'unstarted', null),
      ticket('ANCR-5', 'Done', 'completed', 'Matan Morduch'),
    ])
    expect(projectWait(waiting, viewer)).toEqual(['ANCR-2 with guy.w', 'ANCR-3 in QA', 'ANCR-4 not assigned'])
  })

  it('is yours while a pull request of yours is open, even when the tickets are with others', () => {
    const tickets = [ticket('ANCR-1', 'In Progress', 'started', 'Matan Morduch'), ticket('ANCR-2', 'To Do', 'unstarted', 'Guy')]
    expect(projectWait(of(tickets, [{ state: 'open', author: 'Matan-Morduch' }]), viewer)).toBeNull()
    expect(projectWait(of(tickets, [{ state: 'merged', author: 'Matan-Morduch' }]), viewer)).toEqual(['ANCR-2 with Guy'])
  })

  it('counts the project ticket itself only when nothing under it is open', () => {
    expect(projectWait(of([ticket('ANCR-1', 'In Progress', 'started', 'Matan Morduch')]), viewer)).toBeNull()
    expect(projectWait(of([ticket('ANCR-1', 'In Progress', 'started', 'Matan Morduch'), ticket('ANCR-5', 'Done', 'completed', 'Guy')]), viewer)).toBeNull()
    expect(projectWait(of([ticket('ANCR-1', 'Ready for QA', 'started', 'Matan Morduch')]), viewer)).toEqual(['ANCR-1 in QA'])
    expect(projectWait(of([ticket('ANCR-1', 'In Progress', 'started', 'Daniel Coldham')]), viewer)).toEqual(['ANCR-1 with Daniel'])
  })

  it('a finished project is not waiting, it is done', () => {
    expect(projectWait(of([ticket('ANCR-1', 'Done', 'completed', 'Matan Morduch'), ticket('ANCR-2', 'Failed QA', 'started', 'Guy')]), viewer)).toBeNull()
  })

  it('splits the drawer into yours and waiting, keeping the project you are viewing with yours', () => {
    const mine = { ...(of([ticket('ANCR-1', 'In Progress', 'started', 'Matan Morduch')]) as object), ticket: 'ANCR-1' } as HubProject
    const theirs = { ...(of([ticket('ANCR-7', 'In Progress', 'started', 'Guy')]) as object), ticket: 'ANCR-7' } as HubProject
    expect(drawerGroups([mine, theirs], null, viewer)).toEqual({ yours: [mine], waiting: [{ project: theirs, on: ['ANCR-7 with Guy'] }] })
    expect(drawerGroups([mine, theirs], 'ANCR-7', viewer)).toEqual({ yours: [mine, theirs], waiting: [] })
  })
})
