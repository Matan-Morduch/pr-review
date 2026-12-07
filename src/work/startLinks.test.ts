import { describe, expect, it } from 'vitest'
import { startLinks } from './work'

const TICKET = 'https://linear.app/sayanchor/issue/ANCR-7667/be-voiding-a-bill'

describe('startLinks', () => {
  it('keeps a link still typed in the link box when Start is pressed', () => {
    expect(startLinks([], TICKET, 'a team member found this')).toEqual([TICKET])
  })

  it('takes links pasted into the notes', () => {
    expect(startLinks([], '', `seen here ${TICKET} today`)).toEqual([TICKET])
  })

  it('keeps added links first and drops repeats and text that is not a link', () => {
    expect(startLinks([TICKET], `${TICKET} not-a-link`, 'https://sentry.io/issues/1')).toEqual([TICKET, 'https://sentry.io/issues/1'])
  })
})
