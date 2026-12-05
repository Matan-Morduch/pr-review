import { describe, expect, it } from 'vitest'
import { claudeEnvPrefix } from '../../server/claude.ts'

describe('environment of a Claude run', () => {
  it('design reads and spec checks turn on the canvas tools', () => {
    expect(claudeEnvPrefix('work:design')).toBe('env CLAUDE_CODE_ARTIFACT=1 ')
    expect(claudeEnvPrefix('work:check')).toBe('env CLAUDE_CODE_ARTIFACT=1 ')
  })

  it('a Slack reply keeps its gate switch, and other runs get nothing', () => {
    expect(claudeEnvPrefix('job:handover')).toBe('env CLAUDE_SLACK_SKILL_GATE=off ')
    expect(claudeEnvPrefix('review')).toBe('')
    expect(claudeEnvPrefix('work:understand')).toBe('')
  })
})
