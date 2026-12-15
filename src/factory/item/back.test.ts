import { describe, expect, it } from 'vitest'
import { backOf } from './back'

const iwa = { id: 'ANCR-8723', name: 'IWA bugs' }

describe('the way back from an item', () => {
  it('goes to the project the item is in', () => {
    expect(backOf({ project: iwa, sub: null }, 'ANCR-8726')).toEqual({ label: 'IWA bugs', href: '?item=feature%3AANCR-8723' })
  })
  it('is the ticket when the project has no name', () => {
    expect(backOf({ project: { id: 'ANCR-8723', name: '' }, sub: null }, 'ANCR-8726')?.label).toBe('ANCR-8723')
  })
  it('is not there on the project itself or outside any project', () => {
    expect(backOf({ project: iwa, sub: null }, 'ANCR-8723')).toBeNull()
    expect(backOf({ project: null, sub: null }, 'ANCR-1')).toBeNull()
  })
})
