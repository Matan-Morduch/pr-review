import { describe, expect, it } from 'vitest'
import { clampSnooze, MAX_SNOOZE_MS, snoozeChoices, snoozeNote, toLocalInput } from './snooze'

const NOW = new Date(2026, 11, 11, 19, 0)

describe('snoozeChoices', () => {
  it('offers hours, mornings and seven days, all within a week and in order', () => {
    const choices = snoozeChoices(NOW)
    expect(choices.map((choice) => choice.label)).toEqual(['1 hour', '3 hours', 'Tomorrow 9:00', 'Sun 9:00', 'Mon 9:00', 'Wed 9:00', '7 days'])
    const times = choices.map((choice) => Date.parse(choice.until))
    expect([...times].sort((a, b) => a - b)).toEqual(times)
    expect(times.every((time) => time > NOW.getTime() && time <= NOW.getTime() + MAX_SNOOZE_MS)).toBe(true)
  })
})

describe('clampSnooze', () => {
  it('keeps a time within the week', () => {
    const until = new Date(2026, 11, 14, 9)
    expect(clampSnooze(until, NOW)).toEqual(until)
  })

  it('cuts a time past seven days down to seven days', () => {
    expect(clampSnooze(new Date(2027, 0, 30), NOW)?.getTime()).toBe(NOW.getTime() + MAX_SNOOZE_MS)
  })

  it('refuses a time in the past or an invalid one', () => {
    expect(clampSnooze(new Date(2026, 11, 11, 18), NOW)).toBeNull()
    expect(clampSnooze(new Date('nope'), NOW)).toBeNull()
  })
})

describe('snoozeNote', () => {
  it('shows only the clock for later today', () => {
    expect(snoozeNote(new Date(2026, 11, 11, 20, 5).toISOString(), NOW)).toBe('snoozed till 20:05')
  })

  it('adds the day for another day', () => {
    expect(snoozeNote(new Date(2026, 11, 14, 9).toISOString(), NOW)).toBe('snoozed till Mon 09:00')
  })
})

describe('toLocalInput', () => {
  it('formats for a datetime-local input', () => {
    expect(toLocalInput(new Date(2026, 0, 2, 3, 4))).toBe('2026-01-02T03:04')
  })
})
