import { describe, expect, it } from 'vitest'
import { randomId, uuidFromBytes } from './randomId'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

describe('randomId', () => {
  it('builds a valid version 4 id from random bytes, for pages where the browser offers no randomUUID', () => {
    expect(uuidFromBytes(new Uint8Array(16).fill(255))).toBe('ffffffff-ffff-4fff-bfff-ffffffffffff')
    expect(uuidFromBytes(new Uint8Array(16))).toMatch(UUID)
  })

  it('gives a new valid id each time', () => {
    expect(randomId()).toMatch(UUID)
    expect(randomId()).not.toBe(randomId())
  })
})
