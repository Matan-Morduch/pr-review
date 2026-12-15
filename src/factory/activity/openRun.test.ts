import { describe, expect, it } from 'vitest'
import { askedRun, closeRun, openRun, runOfHref } from './openRun'

describe('a run opened over the page', () => {
  it('is kept until it is closed, without a change of address', () => {
    openRun('job:j1')
    expect(askedRun()).toBe('job:j1')
    closeRun()
    expect(askedRun()).toBeNull()
  })

  it('knows a link to a run, so it opens over the page instead of on Activity', () => {
    expect(runOfHref('?agent=j%3A1')).toBe('job:j:1')
    expect(runOfHref('?at=activity&run=job%3Aj1')).toBe('job:j1')
    expect(runOfHref('?item=bug%3AANCR-1')).toBeNull()
    expect(runOfHref('https://example.com/?agent=j1')).toBeNull()
  })
})
