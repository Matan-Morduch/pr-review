import { describe, expect, it } from 'vitest'
import { plainFailure } from './gitWords'

describe('plainFailure', () => {
  it('says a missing branch in plain words', () => {
    expect(plainFailure('fatal: invalid reference: ancr-2713-s6-protect-pending')).toBe('The branch ancr-2713-s6-protect-pending is not on this machine yet. Try again: the app fetches it now.')
    expect(plainFailure("matan@homebox: fatal: couldn't find remote ref ancr-1-x")).toBe('The branch ancr-1-x is not on this machine yet. Try again: the app fetches it now.')
  })

  it('never leads with a fatal line', () => {
    const said = plainFailure('homebox: warning: x\nfatal: not a git repository (or any of the parent directories): .git')
    expect(said).not.toMatch(/fatal:/)
    expect(said).toBe('Git on the machine could not do it: not a git repository (or any of the parent directories): .git')
  })

  it('leaves other messages as they are', () => {
    expect(plainFailure('dev-vm did not answer within 90s')).toBe('dev-vm did not answer within 90s')
  })
})
