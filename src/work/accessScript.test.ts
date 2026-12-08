import { describe, expect, it } from 'vitest'
import { ACCESS_SCRIPT } from '../../server/accessScript'

describe('the access check sent to a machine', () => {
  it('is valid JavaScript', () => {
    expect(() => new Function('require', 'INPUT', ACCESS_SCRIPT)).not.toThrow()
  })
})
