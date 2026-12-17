import { describe, expect, it } from 'vitest'
import { reviewPlaceOf, withReviewPlace } from './planReviewUrl'

describe('the full-screen review in the address', () => {
  it('reads the part and the row', () => {
    expect(reviewPlaceOf('?item=feature:ANCR-1&review=tasks&row=tasks-0123456789')).toEqual({ part: 'tasks', row: 'tasks-0123456789' })
    expect(reviewPlaceOf('?item=feature:ANCR-1&review=split&row=slices-0123456789-2')).toEqual({ part: 'split', row: 'slices-0123456789-2' })
  })
  it('is closed without a known part, and drops a row it cannot read', () => {
    expect(reviewPlaceOf('?item=feature:ANCR-1')).toBeNull()
    expect(reviewPlaceOf('?review=other')).toBeNull()
    expect(reviewPlaceOf('?review=spec&row=<script>')).toEqual({ part: 'spec', row: null })
  })
  it('keeps the rest of the address when it opens, moves or closes', () => {
    expect(withReviewPlace('?item=feature%3AANCR-1', { part: 'spec', row: null })).toBe('?item=feature%3AANCR-1&review=spec')
    expect(withReviewPlace('?item=feature%3AANCR-1&review=spec&row=spec-0123456789', { part: 'design', row: null })).toBe('?item=feature%3AANCR-1&review=design')
    expect(withReviewPlace('?item=feature%3AANCR-1&review=spec&row=spec-0123456789', null)).toBe('?item=feature%3AANCR-1')
  })
})
