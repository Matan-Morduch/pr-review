import { describe, expect, it } from 'vitest'
import type { HubPr, HubProject } from '../hub/hub'
import { buildToday } from './today'

const pr = (number: number, status: HubPr['status'], extra: Partial<HubPr> = {}): HubPr => ({
  repo: 'anchor-g/mono', number, title: `PR ${number}`, url: '', author: 'me', state: 'open', draft: false, baseRef: 'master', headRef: 'b', headSha: 's',
  additions: 1, deletions: 1, mergedAt: null, tickets: [], parent: null, status, detail: `detail ${number}`, behindParent: false, hasSession: false, ...extra,
})
const project = (prs: HubPr[]) => ({ ticket: 'ANCR-1', prs }) as unknown as HubProject
const NOW = new Date('2026-12-05T12:00:00Z')

describe('Today', () => {
  it('lists what merges by itself and what is ready to review; what needs you comes from the Inbox', () => {
    const today = buildToday(
      [project([pr(1, 'changed'), pr(2, 'asks'), pr(3, 'ready'), pr(4, 'review'), pr(5, 'approved')])],
      [
        { owner: 'anchor-g', repo: 'mono', number: 9, title: 'Q', state: 'stopped', note: 'checks failed', needsYou: false },
        { owner: 'anchor-g', repo: 'mono', number: 8, title: 'R', state: 'queued', note: '', needsYou: false },
      ],
      [],
      NOW,
    )
    expect(today.onTheirWay.map((entry) => entry.number)).toEqual([8])
    expect(today.readyToReview.map((entry) => entry.pr.number)).toEqual([3, 4])
  })

  it('counts PRs merged today and names running work', () => {
    const today = buildToday(
      [project([pr(1, 'merged', { state: 'merged', mergedAt: '2026-12-05T08:00:00Z' }), pr(2, 'merged', { state: 'merged', mergedAt: '2026-12-04T08:00:00Z' })])],
      [],
      [{ key: 'work:w-abc123', kind: 'work:specify', startedAt: '' }, { key: 'x', kind: 'order', startedAt: '' }],
      NOW,
    )
    expect(today.doneToday).toBe(1)
    expect(today.working.map((entry) => entry.label)).toEqual(['Work step: specify', 'Review order'])
  })
})
