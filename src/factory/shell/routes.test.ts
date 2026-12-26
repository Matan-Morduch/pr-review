import { describe, expect, it } from 'vitest'
import { historyItemOf, historyLink, itemLink, placeLink, placeOf, routeOf } from './routes'

describe('addresses of the new places', () => {
  it('reads what it writes', () => {
    expect(routeOf(placeLink('work', { check: 'fold' }))).toEqual({ at: 'work', view: 'items', check: 'fold' })
    expect(routeOf(placeLink('work', { view: 'projects' }))).toEqual({ at: 'work', view: 'projects' })
    expect(routeOf(placeLink('deploy'))).toEqual({ at: 'deploy' })
    expect(routeOf(placeLink('deploy', { setup: '1' }))).toEqual({ at: 'deploy', setup: true })
    expect(routeOf(itemLink('bug:alert:C2:17.3', 'report'))).toEqual({ at: 'item', id: 'bug:alert:C2:17.3', show: 'report' })
  })
  it('opens the setup on the Deploy page from the old Settings › Deploy', () => {
    expect(routeOf('?at=settings&section=deploy')).toEqual({ at: 'deploy', setup: true })
  })
  it('leaves old addresses alone', () => {
    for (const old of ['', '?pr=7', '?project=ANCR-1', '?work=w-abcdef', '?at=nowhere', '?item=<script>']) expect(routeOf(old)).toBeNull()
  })
  it('falls back to the first view and shows an item under Work', () => {
    expect(routeOf('?at=activity&view=%3Cb%3E')).toEqual({ at: 'activity', view: 'now' })
    expect(placeOf({ at: 'item', id: 'feature:ANCR-1', show: null })).toBe('work')
  })
  it('opens the history of one item in the Activity log', () => {
    expect(routeOf(historyLink('feature:ANCR-5737'))).toEqual({ at: 'activity', view: 'history' })
    expect(historyItemOf(historyLink('feature:ANCR-5737'))).toBe('feature:ANCR-5737')
    expect(historyItemOf('?at=activity&view=history&history=%3Cscript%3E')).toBeNull()
    expect(historyItemOf('?at=activity&view=history')).toBeNull()
  })
})
