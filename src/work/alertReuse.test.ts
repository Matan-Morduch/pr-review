import { describe, expect, it } from 'vitest'
import { alertToReuse } from './work'

const item = (id: string, extra: Record<string, unknown> = {}) => ({ id, kind: 'alert', archived: false, started: false, step: null, links: [{ url: 'https://slack.com/archives/C1/p1' }], ...extra })

describe('pressing Investigate again on the same alert', () => {
  it('reuses an open investigation of that alert instead of making a second one', () => {
    expect(alertToReuse([item('w-other', { links: [{ url: 'https://slack.com/archives/C1/p2' }] }), item('w-stranded')], 'https://slack.com/archives/C1/p1')?.id).toBe('w-stranded')
  })

  it('starts fresh when the only one is closed', () => {
    expect(alertToReuse([item('w-closed', { archived: true })], 'https://slack.com/archives/C1/p1')).toBeNull()
  })
})
