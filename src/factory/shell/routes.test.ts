import { describe, expect, it } from 'vitest'
import { itemLink, placeLink, placeOf, routeOf } from './routes'

describe('addresses of the new places', () => {
  it('reads what it writes', () => {
    expect(routeOf(placeLink('inbox'))).toEqual({ at: 'inbox' })
    expect(routeOf(placeLink('work', { view: 'projects' }))).toEqual({ at: 'work', view: 'projects' })
    expect(routeOf(itemLink('bug:alert:C2:17.3', 'report'))).toEqual({ at: 'item', id: 'bug:alert:C2:17.3', show: 'report' })
  })
  it('leaves old addresses alone', () => {
    for (const old of ['', '?pr=7', '?project=ANCR-1', '?work=w-abcdef', '?at=nowhere', '?item=<script>']) expect(routeOf(old)).toBeNull()
  })
  it('falls back to the first view and shows an item under Work', () => {
    expect(routeOf('?at=activity&view=%3Cb%3E')).toEqual({ at: 'activity', view: 'now' })
    expect(placeOf({ at: 'item', id: 'feature:ANCR-1', show: null })).toBe('work')
  })
})
