import { expect, test } from 'vitest'
import type { StackRow } from '../itemTypes'
import { foldStack, isStackOpen, keptStackOpen } from './stackFold'

const row = (number: number, status: StackRow['status'], checked = false) => ({ id: `pr:${number}`, kind: status === 'slice' ? 'slice' : 'pr', number, status, checked }) as StackRow

test('merged PRs fold into one line that says all of them were checked on demo', () => {
  const fold = foldStack([row(1, 'merged', true), row(2, 'merged', true)])
  expect(fold.merged.map((one) => one.number)).toEqual([1, 2])
  expect(fold.open).toEqual([])
  expect(fold.summary).toBe('2 merged · all checked on demo')
})

test('open PRs and slices to build stay as rows in their order; one unchecked merged PR drops the demo words', () => {
  const fold = foldStack([row(1, 'merged', true), row(2, 'review'), row(3, 'merged'), row(4, 'slice')])
  expect(fold.merged.map((one) => one.number)).toEqual([1, 3])
  expect(fold.open.map((one) => one.number)).toEqual([2, 4])
  expect(fold.summary).toBe('2 merged')
})

test('nothing folds while no PR is merged', () => {
  expect(foldStack([row(1, 'review')]).summary).toBeNull()
})

test('the stack starts closed, and stays as you left it until one more PR merges', () => {
  expect(isStackOpen('', 19)).toBe(false)
  const kept = keptStackOpen(19)
  expect(isStackOpen(kept, 19)).toBe(true)
  expect(isStackOpen(kept, 20)).toBe(false)
})

test('a stack opened once in an older version starts closed again', () => {
  expect(isStackOpen('yes', 19)).toBe(false)
})
