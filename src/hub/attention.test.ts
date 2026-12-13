import { describe, expect, it } from 'vitest'
import { attentionOf } from './attention'

describe('who a PR status waits on', () => {
  it('statuses that wait on you are yours; act-now ones are strong', () => {
    expect(attentionOf('asks')).toBe('you-now')
    expect(attentionOf('changed')).toBe('you-now')
    expect(attentionOf('ready')).toBe('you')
    expect(attentionOf('review')).toBe('you')
  })

  it('Claude working is the machine, finished work is settled, the rest is idle', () => {
    expect(attentionOf('claude')).toBe('machine')
    expect(attentionOf('ordering')).toBe('machine')
    expect(attentionOf('approved')).toBe('settled')
    expect(attentionOf('merged')).toBe('settled')
    expect(attentionOf('closed')).toBe('idle')
    expect(attentionOf('waiting')).toBe('idle')
  })
})
