import { describe, expect, it } from 'vitest'
import type { Hub, HubPr, HubProject } from './hub'
import { keepLoadedProjects } from './keepLoaded'

const project = (ticket: string, prs: number[], error: string | null = null): HubProject => ({ ticket, title: ticket, url: '', tickets: [], prs: prs.map((number) => ({ number }) as HubPr), teamPrs: [], error })
const hub = (syncedAt: string, ...projects: HubProject[]): Hub => ({ projects, linear: true, viewer: projects.some((entry) => entry.error) ? '' : 'me', syncedAt })

describe('a hub refresh that failed', () => {
  it('keeps the PRs loaded before and says so', () => {
    const before = hub('t1', project('A-1', [1, 2]), project('B-2', [3]))
    const after = keepLoadedProjects(before, hub('t2', project('A-1', [], 'fetch failed'), project('B-2', [], 'fetch failed')))
    expect(after.projects.map((entry) => entry.prs.length)).toEqual([2, 1])
    expect(after.projects[0].error).toBe('Could not refresh, showing the PRs as last loaded. fetch failed')
    expect(after.syncedAt).toBe('t1')
    expect(after.viewer).toBe('me')
  })

  it('takes a good refresh as it is, also an error that still has PRs or a project never loaded', () => {
    const before = hub('t1', project('A-1', [1, 2]))
    const good = hub('t2', project('A-1', [1], 'Linear: down. Showing PRs matched by title only.'), project('C-3', [], 'fetch failed'))
    expect(keepLoadedProjects(before, good)).toBe(good)
    expect(keepLoadedProjects(null, good)).toBe(good)
    expect(keepLoadedProjects(before, hub('t3', project('A-1', []))).projects[0].prs).toEqual([])
  })
})
