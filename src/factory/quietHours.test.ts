import { describe, expect, it } from 'vitest'
import { isQuiet, readQuietHours, START_QUIET_HOURS } from './quietHours'

const at = (time: string) => Date.parse(`2026-12-13T${time}:00Z`)
const utc = { ...START_QUIET_HOURS, zone: 'UTC' }

describe('quiet hours', () => {
  it('runs over midnight, the end is not quiet any more', () => {
    expect(['19:59', '20:00', '23:30', '00:00', '07:59', '08:00'].map((time) => isQuiet(utc, at(time)))).toEqual([false, true, true, true, true, false])
  })
  it('can be inside one day, switched off, or empty', () => {
    expect(isQuiet({ ...utc, from: '12:00', to: '13:00' }, at('12:30'))).toBe(true)
    expect(isQuiet({ ...utc, from: '12:00', to: '13:00' }, at('13:00'))).toBe(false)
    expect(isQuiet({ ...utc, on: false }, at('23:00'))).toBe(false)
    expect(isQuiet({ ...utc, from: '09:00', to: '09:00' }, at('09:00'))).toBe(false)
  })
  it('counts in your time zone, not the server\'s', () => {
    expect(isQuiet(START_QUIET_HOURS, at('18:30'))).toBe(true)
    expect(isQuiet(utc, at('18:30'))).toBe(false)
  })
  it('reads broken values as the start values', () => {
    expect(readQuietHours({ on: false, from: '25:00', to: '07:15', zone: 'Mars/Base' })).toEqual({ on: false, from: '20:00', to: '07:15', zone: 'Asia/Jerusalem' })
  })
})
