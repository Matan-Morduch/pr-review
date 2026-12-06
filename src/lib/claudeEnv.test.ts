import { describe, expect, it } from 'vitest'
import { claudeEnvPrefix, claudeLine } from '../../server/claude.ts'

describe('environment of a Claude run', () => {
  it('design reads and spec checks turn on the canvas tools', () => {
    expect(claudeEnvPrefix('work:design')).toBe('env CLAUDE_CODE_ARTIFACT=1 ')
    expect(claudeEnvPrefix('work:check')).toBe('env CLAUDE_CODE_ARTIFACT=1 ')
  })

  it('a Slack reply keeps its gate switch, and other runs get nothing', () => {
    expect(claudeEnvPrefix('job:handover')).toBe('env CLAUDE_SLACK_SKILL_GATE=off ')
    expect(claudeEnvPrefix('work:investigate')).toBe('env CLAUDE_SLACK_SKILL_GATE=off ')
    expect(claudeEnvPrefix('review')).toBe('')
    expect(claudeEnvPrefix('work:understand')).toBe('')
  })
})

describe('model of a Claude run', () => {
  const request = { kind: 'job:spec-sync', prompt: 'x', path: '/home/x', sessionId: '00000000-0000-4000-8000-000000000000', resume: false }

  it('every run uses Opus 5.5 and names no other model', () => {
    expect(claudeLine(request)).toContain(' --model claude-opus-5-5 ')
    expect(claudeLine(request)).not.toMatch(/fable|sonnet|--fallback-model/)
  })
})
