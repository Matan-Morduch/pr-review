import { describe, expect, it } from 'vitest'
import { conversationStamp, conversationStampOfLight, type Light, lightQuery, prStamp, prStampOfLight, refOfKey } from '../../server/prStamps.ts'

const light = (over: Partial<Light> = {}): Light => ({
  headRefOid: 'abc',
  baseRefName: 'master',
  updatedAt: '2026-12-15T09:22:42Z',
  state: 'OPEN',
  isDraft: false,
  reviewDecision: 'APPROVED',
  comments: { totalCount: 3 },
  reviews: { totalCount: 1 },
  commits: { totalCount: 2 },
  reviewThreads: { nodes: [{ comments: { totalCount: 2 } }, { comments: { totalCount: 1 } }] },
  last: { nodes: [{ commit: { statusCheckRollup: { state: 'SUCCESS' } } }] },
  ...over,
})

const kept = { updatedAt: '2026-12-15T09:22:42Z', pr: { headSha: 'abc', state: 'open', baseRef: 'master', checks: 'SUCCESS', reviewDecision: 'APPROVED' } }

describe('the facts a kept pull request is checked by', () => {
  it('reads the same from the REST answer and from the light query', () => {
    expect(prStampOfLight(light())).toBe(prStamp(kept))
    expect(prStampOfLight(light({ isDraft: true }))).toBe(prStamp({ ...kept, pr: { ...kept.pr, state: 'draft' } }))
    expect(prStampOfLight(light({ state: 'MERGED' }))).toBe(prStamp({ ...kept, pr: { ...kept.pr, state: 'merged' } }))
  })

  it('moves with a push, an edit, a check, a review decision and a close', () => {
    const base = prStampOfLight(light())
    const moved = [
      light({ headRefOid: 'def' }),
      light({ updatedAt: '2026-12-15T10:00:00Z' }),
      light({ last: { nodes: [{ commit: { statusCheckRollup: { state: 'FAILURE' } } }] } }),
      light({ reviewDecision: 'CHANGES_REQUESTED' }),
      light({ state: 'CLOSED' }),
    ]
    for (const next of moved) expect(prStampOfLight(next)).not.toBe(base)
  })

  it('counts the conversation the same way on both sides', () => {
    expect(conversationStampOfLight(light())).toBe(conversationStamp({ comments: 3, reviews: 1, reviewComments: 3, commits: 2, lastCommit: 'abc' }))
    expect(conversationStampOfLight(light({ comments: { totalCount: 4 } }))).not.toBe(conversationStampOfLight(light()))
  })

  it('asks for many pull requests of several repositories in one query', () => {
    const query = lightQuery(['anchor-g/mono#1', 'anchor-g/mono#2', 'other/repo#7'])
    expect(query.match(/repository\(/g)).toHaveLength(2)
    expect(query).toContain('p1: pullRequest(number: 1)')
    expect(query).toContain('p7: pullRequest(number: 7)')
    expect(query).toContain('rateLimit')
  })

  it('refuses a key that is not a pull request', () => {
    expect(refOfKey('anchor-g/mono#14475')).toEqual({ owner: 'anchor-g', repo: 'mono', number: 14475 })
    expect(() => refOfKey('a"b/c#1')).toThrow()
  })
})
