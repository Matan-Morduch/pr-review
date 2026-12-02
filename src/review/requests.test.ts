import { describe, expect, it } from 'vitest'
import { askPrompt, followUpPrompt } from './prompts'
import { requestFromThread, splitRequests } from './requests'

describe('changes agreed in a question thread', () => {
  it('leaves a plain answer alone', () => {
    expect(splitRequests('It is a pointer dereference.')).toEqual({ text: 'It is a pointer dereference.', requests: [] })
  })

  it('takes the request lines out of the answer and lists them as added', () => {
    const answer = ['Agreed, the names hide the difference.', '', 'REVIEW-REQUEST: Rename `AppliedFor` to `PricedFrom`.', '- REVIEW-REQUEST: Rename `BuiltFor` to `RebuiltFrom`.'].join('\n')
    const { text, requests } = splitRequests(answer)
    expect(requests).toEqual(['Rename `AppliedFor` to `PricedFrom`.', 'Rename `BuiltFor` to `RebuiltFrom`.'])
    expect(text).toContain('Agreed, the names hide the difference.')
    expect(text).toContain('**Added to your next review:**')
    expect(text).not.toContain('REVIEW-REQUEST')
  })

  it('handles an answer that is only a request', () => {
    expect(splitRequests('REVIEW-REQUEST: Drop `PricesFrom`.')).toEqual({ text: '**Added to your next review:** Drop `PricesFrom`.', requests: ['Drop `PricesFrom`.'] })
  })

  it('tells Claude how to hand a change to the next review, in first questions and follow-ups', () => {
    const pr = { ref: 'o/r#1', title: 't', baseRef: 'master', headRef: 'b' } as unknown as Parameters<typeof askPrompt>[0]
    expect(askPrompt(pr, 'a.go', 'line 1', [], 'why?')).toContain('REVIEW-REQUEST:')
    expect(followUpPrompt('a.go', 'line 1', 'yes')).toContain('REVIEW-REQUEST:')
  })

  it('prefills a manual request from the last answer', () => {
    expect(requestFromThread('  Rename it.  ')).toBe('Do what we agreed in my question on this line:\nRename it.')
  })
})
