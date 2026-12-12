import { describe, expect, it } from 'vitest'
import { btwKey, btwQuestion, parseBtwTarget } from './btw'

describe('btwQuestion', () => {
  it('takes the question after /btw', () => {
    expect(btwQuestion('/btw why is S6 red?')).toBe('why is S6 red?')
    expect(btwQuestion('  /BTW\nmulti\nline ')).toBe('multi\nline')
  })

  it('is no /btw for a normal message or a word that only starts the same', () => {
    expect(btwQuestion('btw why?')).toBeNull()
    expect(btwQuestion('/btwx why?')).toBeNull()
    expect(btwQuestion('please /btw')).toBeNull()
  })

  it('an empty /btw has no question', () => {
    expect(btwQuestion('/btw')).toBe('')
  })
})

describe('btw targets', () => {
  it('names each conversation by what it belongs to', () => {
    expect(btwKey({ kind: 'pr', ref: 'Acme/Shop#7' })).toBe('pr:acme/shop#7')
    expect(btwKey({ kind: 'orchestrator', ticket: 'ANCR-1' })).toBe('orchestrator:ANCR-1')
    expect(btwKey({ kind: 'improve' })).toBe('improve')
  })

  it('accepts only well-formed targets from the wire', () => {
    expect(parseBtwTarget({ kind: 'pr', ref: 'acme/shop#7' })).toEqual({ kind: 'pr', ref: 'acme/shop#7' })
    expect(parseBtwTarget({ kind: 'orchestrator', ticket: 'ancr-12' })).toEqual({ kind: 'orchestrator', ticket: 'ANCR-12' })
    expect(parseBtwTarget({ kind: 'pr', ref: '../etc#1' })).toBeNull()
    expect(parseBtwTarget({ kind: 'work', id: 'w-x' })).toBeNull()
    expect(parseBtwTarget({ kind: 'nope' })).toBeNull()
  })
})
