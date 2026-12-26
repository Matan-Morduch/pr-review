import { describe, expect, it } from 'vitest'
import { sessionWords } from './sessionWords'

const free = { hasSession: true, loading: false, machine: 'homebox', down: false, busyFor: null, share: 23 }

describe('sessionWords', () => {
  it('says where the session is, whether it is free and how full', () => {
    expect(sessionWords(free)).toBe('Claude · homebox · free · 23% full')
    expect(sessionWords({ ...free, busyFor: '2:10', share: null })).toBe('Claude · homebox · busy 2:10')
  })

  it('never calls a session free or busy on a machine that is down', () => {
    expect(sessionWords({ ...free, down: true })).toBe('Claude · homebox · down')
    expect(sessionWords({ ...free, down: true, busyFor: '2:10' })).toBe('Claude · homebox · down')
  })

  it('says when there is no session', () => {
    expect(sessionWords({ ...free, hasSession: false })).toBe('Claude · not started')
    expect(sessionWords({ ...free, hasSession: false, loading: true })).toBe('Claude · …')
  })

  it('says a run of its own is working when there is no session, and where', () => {
    expect(sessionWords({ ...free, hasSession: false, machine: 'dev-vm', sideRun: 'writing the walkthrough' })).toBe('Claude · writing the walkthrough on dev-vm')
    expect(sessionWords({ ...free, hasSession: false, loading: true, sideRun: 'writing the walkthrough' })).toBe('Claude · …')
  })
})
