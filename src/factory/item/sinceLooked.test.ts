import { describe, expect, it } from 'vitest'
import type { TimelineRow } from '../itemTimeline'
import { sinceLooked } from './sinceLooked'

const row = (at: string, id: string, text: string, extra: Partial<TimelineRow> = {}): TimelineRow => ({ id, at, text, tone: 'done', by: 'app', ...extra })
const now = new Date(2026, 11, 15, 17, 0)
const local = (day: number, hour: number) => new Date(2026, 11, day, hour, 0).toISOString()

describe('what changed on a project since you last looked', () => {
  const rows = [
    row(local(15, 16), 'event:1', 'Fix a backend bug · ANCR-9595: pull request #15129 opened · When an invoice'),
    row(local(15, 15), 'event:2', 'New bug ticket ANCR-9596: Client can approve again (from Matan Morduch)'),
    row(local(15, 14), 'job:a', 'Test on demo', { detail: '11 of 13 passed · 2 bugs · 5 questions' }),
    row(local(15, 10), 'event:3', 'Merged #14741 into master'),
    row(local(15, 9), 'event:4', 'Merged #14740 into master'),
    row(local(14, 12), 'merge:anchor-g/mono#14739', '#14739 merged'),
    row(local(14, 11), 'merge:anchor-g/mono#14738', '#14738 merged'),
    row(local(13, 15), 'merge:anchor-g/mono#14737', '#14737 merged'),
  ]
  it('counts merges, names one bug and one opened PR, and says how the dev test went', () => {
    expect(sinceLooked(rows, local(14, 8), now)).toBe('Since yesterday: 4 PRs merged · bug ANCR-9596 found · #15129 opened · test on demo: 11 of 13 passed')
  })
  it('names a single merge and counts several bugs and opened PRs', () => {
    const more = [row(local(15, 16), 'event:5', 'New bug ticket ANCR-9597: Another'), row(local(15, 16), 'event:6', 'Fix a bug · ANCR-9597: pull request #15130 opened'), ...rows]
    expect(sinceLooked(more.filter((entry) => !entry.text.startsWith('Merged #14740') && entry.id !== 'job:a'), local(15, 9), now)).toBe('Since 09:00: #14741 merged · 2 bugs found · 2 PRs opened')
  })
  it('counts runs that stopped', () => {
    expect(sinceLooked([row(local(15, 16), 'job:b', 'Test on demo', { tone: 'stopped' }), row(local(15, 16), 'job:c', 'Check production', { tone: 'stopped' })], local(15, 12), now)).toBe('Since 12:00: 2 things stopped')
  })
  it('names the weekday within a week and the date after that', () => {
    expect(sinceLooked(rows, local(11, 8), now)).toMatch(/^Since Friday: 5 PRs merged/)
    expect(sinceLooked(rows, new Date(2026, 10, 30, 8).toISOString(), now)).toMatch(/^Since Nov 30: 5 PRs merged/)
  })
  it('says nothing the first time, or when nothing it counts happened', () => {
    expect(sinceLooked(rows, null, now)).toBe('')
    expect(sinceLooked(rows, local(15, 16), now)).toBe('')
    expect(sinceLooked([row(local(15, 16), 'event:7', 'Stack updated · #14741 updated and pushed')], local(15, 9), now)).toBe('')
  })
  it('does not count the same merge twice', () => {
    expect(sinceLooked([row(local(15, 10), 'event:3', 'Merged #14741 into master'), row(local(15, 10), 'merge:anchor-g/mono#14741', '#14741 merged')], local(15, 9), now)).toBe('Since 09:00: #14741 merged')
  })
})
