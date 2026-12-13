import { describe, expect, it } from 'vitest'
import { cleanWorkHours, isDue, nextWorkTime, sendAtOf, type SendItem, START_WORK_HOURS, waitsToSend } from './sendQueue'

// 13 Dec 2026 is a Sunday, and Jerusalem is two hours ahead of UTC in winter.
const at = (text: string) => Date.parse(`2026-12-${text}:00.000Z`)
const item = (queuedAt: string, message = true): SendItem => ({ id: 's', key: 'k', action: 'handover', project: 'ANCR-1', subject: 'ANCR-9', title: '', why: '', doing: { type: 'comment', ticket: 'ANCR-9', body: '', job: 'j' }, message, queuedAt: new Date(at(queuedAt)).toISOString(), state: 'waiting' })
const iso = (time: number) => new Date(time).toISOString().slice(8, 16)

describe('the send queue', () => {
  it.each([
    ['in work hours: ten minutes', '13T10:00', true, '13T10:10'],
    ['at 3 am: waits for 9:00', '14T01:00', true, '14T07:00'],
    ['Thursday evening: waits for Sunday', '17T15:55', true, '20T07:00'],
    ['a ticket does not wait for work hours', '14T01:00', false, '14T01:10'],
  ])('%s', (_name, queued, message, expected) => expect(iso(sendAtOf(item(queued, message), START_WORK_HOURS))).toBe(expected))

  it('sends only when the time came and it is still work time', () => {
    expect(isDue(item('13T10:00'), START_WORK_HOURS, at('13T10:09'))).toBe(false)
    expect(isDue(item('13T10:00'), START_WORK_HOURS, at('13T10:10'))).toBe(true)
    expect(isDue(item('13T10:00'), START_WORK_HOURS, at('13T20:00'))).toBe(false)
    expect(isDue({ ...item('13T10:00'), state: 'cancelled' }, START_WORK_HOURS, at('13T11:00'))).toBe(false)
  })

  it('refuses hours that would never open', () => {
    expect(nextWorkTime(START_WORK_HOURS, at('13T10:00'))).toBe(at('13T10:00'))
    for (const bad of [null, { days: [], from: '09:00', to: '18:00' }, { days: [1], from: '18:00', to: '09:00' }, { days: [9], from: '09:00', to: '18:00' }, { days: [1], from: '9', to: '18:00' }]) expect(cleanWorkHours(bad, START_WORK_HOURS)).toBeNull()
    expect(cleanWorkHours({ days: [2, 1], from: '10:00', to: '16:00', zone: 'x' }, START_WORK_HOURS)).toEqual({ days: [1, 2], from: '10:00', to: '16:00', zone: 'Asia/Jerusalem' })
  })

  it('knows what is a message and what is a ticket', () => {
    const job = (kind: 'handover' | 'ticket' | 'fix') => waitsToSend({ doing: { type: 'job', request: { kind, subject: '', input: {} } } })
    expect([job('handover'), job('ticket'), job('fix'), waitsToSend({ doing: { type: 'move', ticket: '', to: '', job: '' } })]).toEqual(['message', 'ticket', null, null])
  })
})
