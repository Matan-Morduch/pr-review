import { existsSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { expect, it } from 'vitest'
import { type LandedDeps, type LandedPr, placeLandedCommits } from '../../server/landedCommits'

const pr = (number: number, headSha: string, status: LandedPr['status'] = 'review'): LandedPr => ({ key: `o/r#${number}`, project: 'ANCR-1', headSha, status })
const setUp = (over: Partial<LandedDeps> = {}) => {
  const placed: string[] = []
  const world = { prs: [pr(1, 'a'), pr(2, 'a'), pr(3, 'a'), pr(4, 'a', 'approved')] as LandedPr[] | null, running: 0 }
  const file = path.join(mkdtempSync(path.join(tmpdir(), 'landed-')), 'placed-heads.json')
  const deps: LandedDeps = {
    file,
    isStopped: async () => false,
    openPrs: async () => world.prs,
    hasNewLines: async () => true,
    running: () => world.running,
    place: async ({ key, headSha }) => {
      placed.push(`${key}@${headSha}`)
      world.running += 1
      return 'started'
    },
    started: async () => undefined,
    ...over,
  }
  return { deps, placed, world }
}

it('starts nothing for the commits that were there at the first look', async () => {
  const { deps, placed, world } = setUp()
  world.prs = null
  await placeLandedCommits(deps)
  expect(existsSync(deps.file)).toBe(false)
  world.prs = [pr(1, 'a'), pr(2, 'a')]
  await placeLandedCommits(deps)
  await placeLandedCommits(deps)
  expect(placed).toEqual([])
})

it('tries a commit once, also when its run failed and the order is still old', async () => {
  const { deps, placed, world } = setUp()
  await placeLandedCommits(deps)
  world.prs = [pr(1, 'b'), pr(2, 'a')]
  for (let tick = 0; tick < 5; tick++) {
    world.running = 0
    await placeLandedCommits(deps)
  }
  expect(placed).toEqual(['o/r#1@b'])
  world.prs = [pr(1, 'c'), pr(2, 'a')]
  await placeLandedCommits(deps)
  expect(placed).toEqual(['o/r#1@b', 'o/r#1@c'])
})

it('runs two at a time, leaves approved PRs alone and waits while a PR is busy', async () => {
  const { deps, placed, world } = setUp()
  await placeLandedCommits(deps)
  world.prs = [pr(1, 'b'), pr(2, 'b'), pr(3, 'b'), pr(4, 'b', 'approved')]
  await placeLandedCommits(deps)
  expect(placed).toEqual(['o/r#1@b', 'o/r#2@b'])
  world.running = 0
  await placeLandedCommits({ ...deps, place: async () => 'busy' })
  await placeLandedCommits(deps)
  expect(placed).toEqual(['o/r#1@b', 'o/r#2@b', 'o/r#3@b'])
})

it('starts nothing while Autopilot is paused or its day is used up', async () => {
  const { deps, placed, world } = setUp()
  await placeLandedCommits(deps)
  world.prs = [pr(1, 'b')]
  await placeLandedCommits({ ...deps, isStopped: async () => true })
  expect(placed).toEqual([])
})
