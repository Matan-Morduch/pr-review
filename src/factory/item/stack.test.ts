import { expect, test } from 'vitest'
import type { StackRow } from '../itemTypes'
import { ownTree } from './Stack'
import { sessionRefs } from '../stackUpdate'

const row = (number: number | null, parent: number | null = null) => ({ id: `pr:${number}`, repo: 'a/b', number, parent }) as StackRow

test('the PRs of one ticket read as a tree of their own, lowest number first', () => {
  const rows = [row(5), row(9, 5), row(6, 5), row(2), row(null), row(3, 1)]
  expect(ownTree(rows).map((one) => one.number)).toEqual([2, 3, 5, 6, 9, null])
})

test('a stack update runs in the session of the parent; a merged parent is not asked', () => {
  const pr = (number: number) => ({ repo: 'a/b', number })
  const steps = (ontoMerged: boolean) => [{ pr: pr(2), onto: pr(1), ontoMerged }, { pr: pr(3), onto: pr(2) }]
  expect(sessionRefs(steps(false))).toEqual(['a/b#1', 'a/b#2', 'a/b#3'])
  expect(sessionRefs(steps(true))).toEqual(['a/b#2', 'a/b#3'])
})
