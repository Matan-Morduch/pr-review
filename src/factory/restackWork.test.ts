import { describe, expect, it } from 'vitest'
import type { HubPr, HubProject } from '../hub/hub'
import { type ActionId, type Level, newLevels } from './autopilot'
import { planOf } from './autopilotWork'
import { parentMergedOf, restackCandidates } from './restackWork'

const REPO = 'acme/app'
const pr = (number: number, over: Partial<HubPr> = {}): HubPr => ({ repo: REPO, number, title: `S${number} Part ${number}`, url: '', author: 'me', state: 'open', draft: false, baseRef: 'master', headRef: `b${number}`, headSha: `sha${number}`, additions: 1, deletions: 0, mergedAt: null, tickets: ['AB-1'], parent: null, status: 'review', detail: '', behindParent: false, hasSession: false, ...over })
const project = (prs: HubPr[]): HubProject => ({ ticket: 'AB-1', title: 'Feature', url: '', tickets: [], prs, teamPrs: [], error: null })
const squashed = project([pr(1, { state: 'merged', status: 'merged', headSha: 'last1' }), pr(2, { parent: 1, onMergedParent: true }), pr(3, { parent: 2, baseRef: 'b2' })])
const policy = (level: Level, on = true) => ({ on, levels: { ...newLevels(), restack: level } as Record<ActionId, Level> })
const context = (level: Level, on = true) => ({ policy: policy(level, on), paused: false, today: { runs: 0, cost: 0 }, limits: { runsPerDay: null, budgetPerDay: null } })

describe('restacking after a parent merged', () => {
  it('is one candidate for the stack, keyed by the heads, when Autopilot restacks by itself', () => {
    const [found, ...rest] = restackCandidates(squashed, policy('self'), { busy: false, tried: new Set() })
    expect(rest).toEqual([])
    expect(found).toMatchObject({ key: 'restack:acme/app#2:sha2:last1', action: 'restack', project: 'AB-1', subject: '#2', title: 'Restack #2 on master', doing: { type: 'restack', ticket: 'AB-1' } })
    expect(found.why).toBe('#1 merged; #2 still contains its commits')
  })

  it('runs by itself only with the row on By itself and the switch on', () => {
    const plan = (level: Level, on: boolean) => planOf(restackCandidates(squashed, policy(level, on), { busy: false, tried: new Set() }), context(level, on))
    expect(plan('self', true).run.map((candidate) => candidate.key)).toEqual(['restack:acme/app#2:sha2:last1'])
    expect(plan('self', false).skip.map(({ why }) => why)).toEqual(['off'])
  })

  it('leaves Ask me to the Next card, and never asks twice for the same heads or while a restack runs', () => {
    expect(restackCandidates(squashed, policy('ask'), { busy: false, tried: new Set() })).toEqual([])
    expect(restackCandidates(squashed, policy('never'), { busy: false, tried: new Set() })).toEqual([])
    expect(restackCandidates(squashed, policy('self'), { busy: true, tried: new Set() })).toEqual([])
    expect(restackCandidates(squashed, policy('self'), { busy: false, tried: new Set(['restack:acme/app#2:sha2:last1']) })).toEqual([])
  })

  it('has nothing to do when no PR sits on a merged parent', () => {
    expect(restackCandidates(project([pr(1), pr(2, { parent: 1, behindParent: true, baseRef: 'b1' })]), policy('self'), { busy: false, tried: new Set() })).toEqual([])
  })
})

describe('what the PR page says about a merged parent', () => {
  it('names the PR, its parent and the base while the branch still holds the parent', () => {
    expect(parentMergedOf(squashed, squashed.prs[1])).toEqual({ pr: 'S2', parent: 'S1', parentNumber: 1, base: 'master' })
    expect(parentMergedOf(squashed, squashed.prs[2])).toBeNull()
    expect(parentMergedOf(null, squashed.prs[1])).toBeNull()
  })
})
