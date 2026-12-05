import { describe, expect, it } from 'vitest'
import { isFinished, splitProjects } from './hubFold'

const project = (states: ('open' | 'merged' | 'closed')[]) => ({ prs: states.map((state) => ({ state })) }) as never

describe('finished projects fold away on the hub', () => {
  it('a project is finished when it has PRs and none is open', () => {
    expect(isFinished(project(['merged', 'closed']))).toBe(true)
    expect(isFinished(project(['merged', 'open']))).toBe(false)
    expect(isFinished(project([]))).toBe(false)
  })

  it('keeps the order within each list', () => {
    const a = project(['open'])
    const b = project(['merged'])
    const c = project([])
    expect(splitProjects([a, b, c])).toEqual({ active: [a, c], finished: [b] })
  })
})
