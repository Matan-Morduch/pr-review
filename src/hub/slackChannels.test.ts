import { describe, expect, it } from 'vitest'
import { parseChannels } from './slackChannels'

describe('the Slack channel list', () => {
  it("reads the channel names from the end of Claude's answer, sorted and with a hash", () => {
    expect(parseChannels('I found two.\n{"channels": ["zeta", "#alpha", "alpha"]}')).toEqual(['#alpha', '#zeta'])
  })

  it('drops entries that are not channel names', () => {
    expect(parseChannels('{"channels": ["ok-name", "has space", 7, ""]}')).toEqual(['#ok-name'])
  })

  it('says nothing was found when the answer has no list', () => {
    expect(parseChannels('Slack is not connected.')).toBeNull()
    expect(parseChannels('{"channels": []}')).toBeNull()
  })
})
