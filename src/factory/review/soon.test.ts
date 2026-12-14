import { expect, it, vi } from 'vitest'
import { soon } from '../../../server/soon.ts'

const after = <T>(ms: number, value: T) => new Promise<T>((resolve) => setTimeout(() => resolve(value), ms))

it('gives the proofs when they are quick, and tells nobody', async () => {
  const late = vi.fn()
  expect(await soon(after(1, 'proofs'), late, 200)).toBe('proofs')
  expect(late).not.toHaveBeenCalled()
})

it('does not let the page wait for slow proofs, and tells it when they are there', async () => {
  const late = vi.fn()
  const work = after(60, 'proofs')
  expect(await soon(work, late, 10)).toBeNull()
  expect(late).not.toHaveBeenCalled()
  await work
  expect(late).toHaveBeenCalledTimes(1)
})

it('a check that failed wakes no page, or it would ask for ever', async () => {
  const late = vi.fn()
  const work = after(40, null)
  expect(await soon(work, late, 10)).toBeNull()
  await work
  expect(late).not.toHaveBeenCalled()
})
