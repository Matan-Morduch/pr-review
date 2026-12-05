import { describe, expect, it } from 'vitest'
import type { HubProject } from '../hub/hub'
import { groupQueue } from './mergeView'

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
