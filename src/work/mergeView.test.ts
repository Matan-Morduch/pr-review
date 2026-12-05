import { describe, expect, it } from 'vitest'
import type { HubProject } from '../hub/hub'
import { groupQueue, recentEntries } from './mergeView'

const entry = (number: number, state: 'queued' | 'merged' | 'stopped', needsYou = false) => ({ owner: 'anchor-g', repo: 'mono', number, title: `PR ${number}`, state, note: '', needsYou })

describe('merge queue page', () => {
  it('groups by project, in PR order, with a plain state', () => {
    const projects = [{ ticket: 'ANCR-8229', title: 'Payments ports', prs: [{ number: 13557 }, { number: 13555 }] }] as unknown as HubProject[]
    const groups = groupQueue([entry(13557, 'queued', true), entry(13555, 'merged'), entry(9, 'stopped')], projects)
    expect(groups.map((group) => group.title)).toEqual(['Payments ports', 'Outside a project'])
    expect(groups[0].entries.map((item) => [item.number, item.label])).toEqual([
      [13555, 'Merged'],
      [13557, 'Needs you'],
    ])
    expect(groups[1].entries[0].label).toBe('Stopped')
  })
})

describe('merged PRs leave the queue after a day', () => {
  const now = Date.parse('2026-12-05T12:00:00Z')
  const merged = (mergedAt: string | null, checkedAt: string) => ({ state: 'merged' as const, mergedAt, checkedAt, queuedAt: '2026-12-01T00:00:00Z' })

  it('keeps a PR merged less than 24 hours ago and drops older ones', () => {
    expect(recentEntries([merged('2026-12-04T13:00:00Z', '2026-12-04T13:00:00Z')], now)).toHaveLength(1)
    expect(recentEntries([merged('2026-12-04T11:00:00Z', '2026-12-05T11:00:00Z')], now)).toHaveLength(0)
  })

  it('without a merge time it goes by the last check', () => {
    expect(recentEntries([merged(null, '2026-12-03T00:00:00Z')], now)).toHaveLength(0)
  })

  it('never drops a PR that is still on its way or stopped', () => {
    expect(recentEntries([{ state: 'queued', mergedAt: null, checkedAt: '2020-01-01T00:00:00Z', queuedAt: '2020-01-01T00:00:00Z' }, { state: 'stopped', mergedAt: null, checkedAt: null, queuedAt: '2020-01-01T00:00:00Z' }], now)).toHaveLength(2)
  })
})
