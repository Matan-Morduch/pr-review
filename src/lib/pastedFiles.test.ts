import { expect, it } from 'vitest'
import { namedFile } from './pastedFiles'

const now = new Date('2026-12-14T10:00:00.000Z')
it('gives every pasted screenshot a name of its own', () => {
  const shot = new File(['x'], 'image.png', { type: 'image/png' })
  expect(namedFile(shot, 0, now)).toMatchObject({ name: 'pasted-2026-12-14T10-00-00-000Z-0.png', type: 'image/png' })
  expect(namedFile(shot, 1, now).name).not.toBe(namedFile(shot, 0, now).name)
})
it('keeps the name of a real file', () => {
  expect(namedFile(new File(['x'], 'plan.pdf'), 0, now).name).toBe('plan.pdf')
})
