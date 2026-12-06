import { describe, expect, it } from 'vitest'
import { slackHref } from './slackLink'

describe('opening Slack links in the Slack app', () => {
  it('turns a message permalink into a slack:// link to that message', () => {
    expect(slackHref('https://anchor-billing.slack.com/archives/C0601301CJV/p1796195213803719')).toBe('slack://channel?team=T02H7PE4FH7&id=C0601301CJV&message=1796195213.803719')
  })

  it('opens a reply inside its thread', () => {
    expect(slackHref('https://anchor-billing.slack.com/archives/C02GWV1PHM0/p1796393265427159?thread_ts=1796393232.093489&cid=C02GWV1PHM0')).toBe(
      'slack://channel?team=T02H7PE4FH7&id=C02GWV1PHM0&message=1796393265.427159&thread_ts=1796393232.093489',
    )
  })

  it('leaves other links alone', () => {
    expect(slackHref('https://github.com/anchor-g/mono/pull/1')).toBe('https://github.com/anchor-g/mono/pull/1')
    expect(slackHref('https://anchor-billing.slack.com/archives/C0601301CJV')).toBe('https://anchor-billing.slack.com/archives/C0601301CJV')
  })
})
