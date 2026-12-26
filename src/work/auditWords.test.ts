import { describe, expect, it } from 'vitest'
import { checkPurpose } from './auditWords'

describe('checkPurpose', () => {
  it('says what a check of the repository is for', () => {
    expect(checkPurpose('implementation-readiness audit')).toBe('Check before building')
    expect(checkPurpose('Tasks-completeness')).toBe('Check that no task is missing')
    expect(checkPurpose('cross-spec audit')).toBe('Check that it fits the other features')
    expect(checkPurpose('Architecture readiness audit')).toBe('Check of the technical plan')
  })
  it('keeps a name it does not know, without the word audit', () => {
    expect(checkPurpose('security audit')).toBe('security')
    expect(checkPurpose('S3 writes every invoice in one transaction')).toBe('S3 writes every invoice in one transaction')
  })
})
