import { describe, expect, it } from 'vitest'
import { inPageChange } from './urlParam'

describe('moving inside a project page', () => {
  it('swaps the opened bug, improvement or orchestrator without leaving the project page', () => {
    expect(inPageChange('?project=ANCR-1&bug=a.0', '?project=ANCR-1&improvement=i1')).toEqual({ bug: null, improvement: 'i1', orchestrator: null, ticket: null })
    expect(inPageChange('?project=ANCR-1', '?project=ANCR-1&orchestrator=1')).toEqual({ bug: null, improvement: null, orchestrator: '1', ticket: null })
  })

  it('leaves the page for another project, a PR or a work item', () => {
    expect(inPageChange('?project=ANCR-1', '?project=ANCR-2&bug=a.0')).toBeNull()
    expect(inPageChange('?pr=x%231', '?project=ANCR-1&bug=a.0')).toBeNull()
    expect(inPageChange('?project=ANCR-1', '?work=w-abcdef')).toBeNull()
  })
})
