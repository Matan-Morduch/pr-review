import { describe, expect, it } from 'vitest'
import { bugSessionOf, sideJobOf } from './bugSession'
import { BUG_TALK, type Job, jobPrompt } from './jobs'

const job = (id: string, change: Partial<Job> = {}): Job => ({ id, ticket: 'SHOP-1', kind: 'investigate', subject: 'SHOP-2', input: { bug: 'SHOP-2' }, state: 'done', by: 'app', createdAt: id, startedAt: id, finishedAt: id, result: null, answer: '', seen: true, sessionId: 'own', ...change })
const shared = (id: string, bug: string) => job(id, { kind: 'chat', subject: BUG_TALK, input: { bug }, sessionId: 'shared' })

describe('the session a bug chat talks to', () => {
  it('is the one that worked on the bug, when there is one', () => {
    expect(bugSessionOf('SHOP-2', [job('1')])).toBe('worked')
    expect(bugSessionOf('SHOP-2', [job('1', { kind: 'chat' })])).toBe('talked')
    expect(bugSessionOf('SHOP-2', [])).toBe('none')
  })

  it('is not the shared bug talk, a check on demo, a run that failed or another bug', () => {
    expect(bugSessionOf('SHOP-2', [shared('1', 'SHOP-2'), job('2', { kind: 'verify', subject: '#7', input: { bugs: 'SHOP-2' } }), job('3', { state: 'failed' }), job('4', { subject: 'SHOP-3' })])).toBe('none')
  })
})

describe('a side question in a bug chat', () => {
  it('stays in one thread while the chat goes on: it is kept under the first run of the same session', () => {
    const before = [job('1'), job('2', { kind: 'chat' })]
    expect(sideJobOf('SHOP-2', before)).toBe('1')
    expect(sideJobOf('SHOP-2', [...before, job('3', { kind: 'chat' }), job('4', { kind: 'chat', state: 'queued', sessionId: undefined })])).toBe('1')
  })

  it('moves to the newest session, and falls back to an older shared talk', () => {
    expect(sideJobOf('SHOP-2', [job('1'), job('2', { kind: 'fix', sessionId: 'newer' })])).toBe('2')
    expect(sideJobOf('SHOP-2', [shared('1', 'SHOP-3'), shared('2', 'SHOP-2')])).toBe('2')
    expect(sideJobOf('SHOP-2', [])).toBeNull()
  })
})

describe('what Claude is told in a bug chat', () => {
  const settings = { fullstack: null, slackChannel: null, readChannels: [], auto: true }
  it('knows whether this session is about one bug or holds every bug question', () => {
    const ask = (subject: string) => jobPrompt({ ticket: 'SHOP-1', kind: 'chat', subject, input: { bug: 'SHOP-2', message: 'why?' } }, settings)
    expect(ask('SHOP-2')).not.toContain('any bug of this project')
    expect(ask('SHOP-2')).toContain('do not change code')
    expect(ask(BUG_TALK)).toContain('any bug of this project')
  })
})
