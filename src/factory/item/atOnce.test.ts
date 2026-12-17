import { expect, it } from 'vitest'
import { atOnceNote } from './AtOnce'

it('says how many slots are used and which slices hold them', () => {
  expect(atOnceNote(2, ['S2', 'S6'])).toBe('2 of 2 used · S2, S6 building now')
  expect(atOnceNote('fit', [])).toBe("As many as the machines have room for, under each one's CPU limit · none building now")
})
