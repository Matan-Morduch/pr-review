export interface LinearChild {
  id: string
  identifier: string
  state: { id: string; name: string; type: string }
}

export interface ChildToReopen {
  id: string
  identifier: string
  stateId: string
  stateName: string
}

export const closesState = (type: string): boolean => type === 'completed' || type === 'canceled'

export const openChildren = (children: LinearChild[]): LinearChild[] => children.filter((child) => !closesState(child.state.type))

export const childrenToReopen = (openBefore: LinearChild[], after: LinearChild[]): ChildToReopen[] =>
  openBefore.flatMap((before) => {
    const now = after.find((child) => child.id === before.id)
    return now && closesState(now.state.type) ? [{ id: before.id, identifier: before.identifier, stateId: before.state.id, stateName: before.state.name }] : []
  })
