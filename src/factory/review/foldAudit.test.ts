import { describe, expect, it } from 'vitest'
import type { AppEvent } from '../events'
import { auditCount, type FoldedStep, type FoldStore, openAudit, withAuditOfDay, withFolded, withVerdict } from './foldAudit'

const now = '2026-12-13T10:00:00.000Z'
const before = (hours: number) => new Date(Date.parse(now) - hours * 3_600_000).toISOString()
const step = (key: string, pr = 'a/b#1'): FoldedStep => ({ pr, key, title: key, kind: 'rename', note: 'a → b', files: [] })
const EMPTY: FoldStore = { pool: [], audits: [] }
const many = withFolded(EMPTY, Array.from({ length: 9 }, (_, at) => step(`s${at}`)), before(2))

describe('the fold audit', () => {
  it('picks one folded step a day, the same one however often it is asked', () => {
    const first = withAuditOfDay(many, '2026-12-13', now)
    expect(first.audits).toHaveLength(1)
    expect(first.pool).toHaveLength(8)
    expect(withAuditOfDay(many, '2026-12-13', before(1)).audits[0].step.key).toBe(first.audits[0].step.key)
    expect(withAuditOfDay(first, '2026-12-13', now)).toBe(first)
  })
  it('picks by the day, so it is not always the first', () => {
    const picked = new Set(Array.from({ length: 12 }, (_, day) => withAuditOfDay(many, `2026-12-${day + 10}`, now).audits[0].step.key))
    expect(picked.size).toBeGreaterThan(3)
  })
  it('waits for your answer before the next one, and never asks about a step twice', () => {
    const first = withAuditOfDay(many, '2026-12-13', now)
    expect(withAuditOfDay(first, '2026-12-14', now).audits).toHaveLength(1)
    const answered = withVerdict(first, first.audits[0].id, 'fine', now)
    expect(openAudit(answered)).toBeNull()
    const second = withAuditOfDay(answered, '2026-12-14', now)
    expect(second.audits).toHaveLength(2)
    expect(withFolded(second, [first.audits[0].step, second.audits[1].step], now)).toBe(second)
  })
  it('takes a step of today before an older one, and forgets steps after a week', () => {
    const mixed = withFolded(withFolded(EMPTY, [step('old')], before(50)), [step('new')], before(1))
    expect(withAuditOfDay(mixed, '2026-12-13', now).audits[0].step.key).toBe('new')
    expect(withAuditOfDay(withFolded(EMPTY, [step('gone')], before(24 * 8)), '2026-12-13', now)).toEqual(EMPTY)
  })
  it('has nothing to ask when nothing folded', () => expect(withAuditOfDay(EMPTY, '2026-12-13', now)).toBe(EMPTY))
  it('counts how often a fold hid logic', () => {
    const event = (at: string, hidLogic: boolean): AppEvent => ({ id: at, at, type: 'fold.audit', by: 'you', text: '', data: { hidLogic } })
    expect(auditCount([event(before(300), true), event(before(5), false), event(before(3), true)], before(24), now)).toEqual({ checked: 2, hiddenLogic: 1 })
  })
})
