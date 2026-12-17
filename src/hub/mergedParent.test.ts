import { describe, expect, it } from 'vitest'
import { carriesMergedParent, type Compared } from './mergedParent'

const S1_HEAD = '2d62bac8'
const compareOf = (answers: Record<string, Compared>) => async (range: string) => {
  const found = answers[range]
  if (!found) throw new Error(`asked ${range}`)
  return found
}

describe('a child of a merged parent', () => {
  it('carries the parent when it forked from an older head of a squash-merged parent', async () => {
    const compare = compareOf({
      [`${S1_HEAD}...s2`]: { ahead_by: 7, behind_by: 20, merge_base_commit: { sha: '0c7a4816' } },
      'master...0c7a4816': { ahead_by: 13, behind_by: 8 },
    })
    expect(await carriesMergedParent(compare, { headSha: S1_HEAD, baseRef: 'master' }, 's2')).toBe(true)
  })

  it('carries nothing when the parent was merged with a merge commit: its commits are in the base', async () => {
    const compare = compareOf({ [`${S1_HEAD}...s2`]: { ahead_by: 3, behind_by: 0, merge_base_commit: { sha: S1_HEAD } }, [`master...${S1_HEAD}`]: { ahead_by: 0, behind_by: 4 } })
    expect(await carriesMergedParent(compare, { headSha: S1_HEAD, baseRef: 'master' }, 's2')).toBe(false)
  })

  it('carries nothing once it was restacked onto the base', async () => {
    const compare = compareOf({ [`${S1_HEAD}...s2new`]: { ahead_by: 5, behind_by: 21, merge_base_commit: { sha: 'm0' } }, 'master...m0': { ahead_by: 0, behind_by: 9 } })
    expect(await carriesMergedParent(compare, { headSha: S1_HEAD, baseRef: 'master' }, 's2new')).toBe(false)
  })

  it('asks for a base with a slash in its name safely', async () => {
    const asked: string[] = []
    await carriesMergedParent(async (range) => (asked.push(range), { ahead_by: 1, merge_base_commit: { sha: 'm' } }), { headSha: 'h', baseRef: 'release/1' }, 'c')
    expect(asked[1]).toBe('release%2F1...m')
  })
})
