import { describe, expect, it } from 'vitest'
import { readableSessionLines, sessionProblem } from './sessionsView'

describe('why a session could not open', () => {
  it('reads the message out of a herdr error', () => {
    expect(sessionProblem('{"error":{"code":"worktree_create_failed","message":"fatal: invalid reference: origin/x"},"id":"cli:worktree:create"}')).toBe('fatal: invalid reference: origin/x')
  })

  it('keeps the words before a herdr error', () => {
    expect(sessionProblem('Claude did not start in herdr: {"error":{"code":"agent_not_ready","message":"agent w-s1 is blocked during startup and is not ready for prompts"},"id":"cli:agent:start"}')).toBe(
      'Claude did not start in herdr: agent w-s1 is blocked during startup and is not ready for prompts',
    )
  })

  it('says herdr did not answer when the call to it timed out', () => {
    expect(sessionProblem('spawnSync /opt/homebrew/bin/herdr ETIMEDOUT')).toBe('the machine did not answer in time')
  })

  it('leaves any other text as it is', () => {
    expect(sessionProblem('no machine called x')).toBe('no machine called x')
  })
})

describe('a [session] line in a chat answer', () => {
  it('shows who opens where, without the prompt', () => {
    const text = 'Both are ready.\n\n[session] {"machine": "homebox", "name": "ancr-1-s1", "branch": "matan/s1", "base": "matan/idea", "prompt": "You build slice S1.\\n\\nRULES: never merge."}\n\nDone.'
    expect(readableSessionLines(text)).toBe('Both are ready.\n\n→ Starts another Claude, **ancr-1-s1**, on homebox: branch `matan/s1` from `matan/idea`\n\nDone.')
  })

  it('drops a bare [session] mark', () => {
    expect(readableSessionLines('Here.\n\n[session]')).toBe('Here.\n')
  })

  it('reads the message out of a herdr error the app reported', () => {
    expect(readableSessionLines('The app: Claude could not start w-s1: {"error":{"code":"x","message":"fatal: invalid reference"},"id":"y"}')).toBe('The app: Claude could not start w-s1: fatal: invalid reference')
  })

  it('leaves a line that is not a valid session as it is', () => {
    expect(readableSessionLines('[session] {broken')).toBe('[session] {broken')
  })
})
