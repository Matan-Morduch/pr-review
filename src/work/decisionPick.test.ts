import { describe, expect, it } from 'vitest'
import { pickedOf } from './decisionPick'

describe('which option a question card shows as picked', () => {
  it('shows the saved choice', () => {
    expect(pickedOf({ choice: '3', own: null }, false)).toBe('3')
  })

  it('shows only your own answer once you start writing one, even with a choice saved', () => {
    expect(pickedOf({ choice: '3', own: null }, true)).toBe('own')
  })

  it('shows a saved own answer', () => {
    expect(pickedOf({ choice: null, own: 'my words' }, false)).toBe('own')
  })

  it('shows nothing before you answer', () => {
    expect(pickedOf(null, false)).toBeNull()
  })
})
