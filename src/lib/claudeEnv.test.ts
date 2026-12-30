import { describe, expect, it } from 'vitest'
import { claudeEnvPrefix, claudeLine, isValidRunRequest, mergeQueueRun } from '../../server/claude.ts'

describe('environment of a Claude run', () => {
  it('design reads and spec checks turn on the canvas tools', () => {
    expect(claudeEnvPrefix('work:design')).toBe('env CLAUDE_CODE_ARTIFACT=1 ')
    expect(claudeEnvPrefix('work:check')).toBe('env CLAUDE_CODE_ARTIFACT=1 ')
  })

  it('the conversation and the task run can open and make claude.ai pages', () => {
    expect(claudeEnvPrefix('work:ask')).toBe('env CLAUDE_CODE_ARTIFACT=1 ')
    expect(claudeEnvPrefix('work:task-run')).toBe('env CLAUDE_CODE_ARTIFACT=1 ')
  })

  it('a Slack reply keeps its gate switch, and other runs get nothing', () => {
    expect(claudeEnvPrefix('job:handover')).toBe('env CLAUDE_SLACK_SKILL_GATE=off ')
    expect(claudeEnvPrefix('work:investigate')).toBe('env CLAUDE_SLACK_SKILL_GATE=off ')
    expect(claudeEnvPrefix('work:reply')).toBe('env CLAUDE_SLACK_SKILL_GATE=off ')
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

describe('session of a Claude run', () => {
  const request = { kind: 'work:side', prompt: 'x', path: '/home/x', sessionId: '00000000-0000-4000-8000-000000000001', resume: false }

  it('starts or resumes its own session', () => {
    expect(claudeLine(request)).toContain('then echo --resume; else echo --session-id; fi) 00000000-0000-4000-8000-000000000001')
  })

  it('a fork starts as a copy of the session it forks, under its own id, and resumes itself after that', () => {
    const line = claudeLine({ ...request, forkFrom: '00000000-0000-4000-8000-000000000002' })
    expect(line).toContain('then echo --resume; else echo --resume 00000000-0000-4000-8000-000000000002 --fork-session --session-id; fi) 00000000-0000-4000-8000-000000000001')
  })

  it('ignores a fork source that is not a session id', () => {
    expect(claudeLine({ ...request, forkFrom: '$(rm -rf ~)' })).not.toContain('rm -rf')
  })
})

describe('privacy plugin of a merge queue run', () => {
  const target = { cwd: '/home/x/pr-review-worktrees/mono-1', sessionId: '00000000-0000-4000-8000-000000000003' }
  const off = `--settings '{"enabledPlugins":{"cc-plugin-privacy@builtin":false}}'`

  it('a merge queue run is a chat in the PR session with the privacy plugin off', () => {
    const request = mergeQueueRun('merge master in', target, 'dev-vm', 'merge-fix')
    expect(request).toEqual({ kind: 'chat', prompt: 'merge master in', path: target.cwd, sessionId: target.sessionId, resume: true, host: 'dev-vm', policy: 'merge-fix', withoutPrivacyPlugin: true })
    expect(claudeLine(request)).toContain(` ${off} `)
  })

  it('every other run keeps the privacy plugin', () => {
    expect(claudeLine({ kind: 'chat', prompt: 'x', path: target.cwd, sessionId: target.sessionId, resume: true })).not.toContain('--settings')
  })

  it('a request from the browser cannot turn the privacy plugin off', () => {
    const sent = { kind: 'chat', prompt: 'x', path: target.cwd, sessionId: target.sessionId, resume: true }
    expect(isValidRunRequest(sent)).toBe(true)
    expect(isValidRunRequest({ ...sent, withoutPrivacyPlugin: true })).toBe(false)
    expect(isValidRunRequest({ ...sent, policy: 'herdr-session' })).toBe(false)
  })
})
