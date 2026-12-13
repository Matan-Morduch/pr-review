import { describe, expect, it } from 'vitest'
import { QUIET_X, quietlyClosed, slackLinksOf } from './quietClose'

describe('quietlyClosed', () => {
  it('archives the item and records that nothing was posted or canceled', () => {
    const item = { id: 'w-1', archived: false, closed: null }
    expect(quietlyClosed(item, '2026-12-13T12:00:00.000Z')).toEqual({
      id: 'w-1',
      archived: true,
      closed: { at: '2026-12-13T12:00:00.000Z', x: QUIET_X, canceled: [], note: '' },
    })
  })
})

describe('slackLinksOf', () => {
  it('keeps only the Slack links, which are the alerts to take off the list', () => {
    const links = [
      { kind: 'slack', url: 'https://x.slack.com/archives/C1/p1' },
      { kind: 'linear', url: 'https://linear.app/a/issue/ANCR-1' },
    ]
    expect(slackLinksOf(links)).toEqual(['https://x.slack.com/archives/C1/p1'])
  })

  it('gives nothing when the item has no Slack link', () => {
    expect(slackLinksOf([])).toEqual([])
  })
})
