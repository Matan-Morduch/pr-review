import { describe, expect, it } from 'vitest'
import { wordsThen } from './savedWords'

describe('a row you cleared stays cleared after the words changed', () => {
  it('turns a line back to the words it was remembered by', () => {
    expect(wordsThen('round 2 · some lines viewed')).toBe('cycle 2 · some lines viewed')
    expect(wordsThen('3 parts planned')).toBe('3 slices planned')
    expect(wordsThen('Update the stack · S4 #4 needs the newest S3 #3')).toBe('Update the stack · S4 #4 is behind S3 #3')
  })
  it('leaves every other line alone', () => expect(wordsThen('2 comments not sent')).toBe('2 comments not sent'))
})
