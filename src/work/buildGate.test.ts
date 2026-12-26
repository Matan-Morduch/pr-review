import { describe, expect, it } from 'vitest'
import { answerAudit, auditAnswersText, buildBlock, openAudits, withSplitAudits } from './buildGate'
import type { Audit } from './work'

const audit = (name: string, status: Audit['status'], extra: Partial<Audit> = {}): Audit => ({ name, status, note: '', ...extra })
const item = { audits: [audit('cross-spec', 'pass'), audit('implementation-readiness', 'needs-you', { note: 'no flag owner' })] }

describe('an open audit', () => {
  it('blocks the build and says which one', () => {
    expect(buildBlock(item)).toBe('A check before building waits for you: Check before building. Answer it before the build starts.')
    expect(buildBlock({ audits: [audit('a', 'needs-you'), audit('b', 'needs-you')] })).toBe('2 checks before building wait for you: a, b. Answer them before the build starts.')
    expect(buildBlock({ audits: [audit('a', 'pass')] })).toBeNull()
    expect(buildBlock({ audits: [] })).toBeNull()
  })

  it('opens the build once Matan answered it, and Claude gets the answer', () => {
    const answered = answerAudit(item, { name: 'implementation-readiness', text: ' Dana owns the flag ' })
    expect(openAudits(answered)).toEqual([])
    expect(auditAnswersText(answered)).toContain('- implementation-readiness (no flag owner): Dana owns the flag')
    expect(auditAnswersText(item)).toBe('')
  })

  it('is open again when the answer is emptied, and ignores nonsense', () => {
    expect(openAudits(answerAudit(answerAudit(item, { name: 'implementation-readiness', text: 'ok' }), { name: 'implementation-readiness', text: ' ' }))).toHaveLength(1)
    expect(answerAudit(item, { name: 4 })).toBe(item)
    expect(answerAudit(item, null)).toBe(item)
  })
})

describe('writing the tasks again', () => {
  it('replaces the audits of the last split, and keeps the ones of the plan', () => {
    const first = withSplitAudits([audit('cross-spec', 'pass')], [audit('tasks', 'pass'), audit('readiness', 'needs-you')])
    const second = withSplitAudits(first, [audit('tasks-completeness', 'pass'), audit('readiness', 'pass')])
    expect(second.map((entry) => [entry.name, entry.status])).toEqual([['cross-spec', 'pass'], ['tasks-completeness', 'pass'], ['readiness', 'pass']])
  })

  it('drops an open audit saved before the app knew where it came from', () => {
    expect(buildBlock({ audits: withSplitAudits(item.audits, [audit('readiness audit', 'pass')]) })).toBeNull()
  })

  it('keeps what is known when the answer had no audits', () => {
    expect(withSplitAudits(item.audits, [])).toEqual(item.audits)
  })
})
