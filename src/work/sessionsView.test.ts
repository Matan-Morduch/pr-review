import { describe, expect, it } from 'vitest'
import { kindWord, latestSessions, readableSessionLines, sessionProblem } from './sessionsView'

const at = (minute: number) => `2026-12-13T11:${String(minute).padStart(2, '0')}:00.000Z`

describe('sessions shown on the build', () => {
  it('keeps only the last attempt of each session, in the order they first opened', () => {
    const sessions = [
      { name: 'w-s1', machine: 'mac', branch: 'b1', at: at(32), error: 'spawnSync /opt/homebrew/bin/herdr ETIMEDOUT' },
      { name: 'w-s2', machine: 'mac', branch: 'b2', at: at(35), error: 'spawnSync /opt/homebrew/bin/herdr ETIMEDOUT' },
      { name: 'w-s1', machine: 'homebox', branch: 'b1', at: at(54) },
      { name: 'w-s2', machine: 'homebox', branch: 'b2', at: at(57), error: 'later failure' },
    ]
    expect(latestSessions(sessions)).toEqual([sessions[2], sessions[3]])
  })
})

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
    expect(sessionProblem('spawnSync /opt/homebrew/bin/herdr ETIMEDOUT')).toBe('herdr did not answer in time')
  })

  it('leaves any other text as it is', () => {
    expect(sessionProblem('no machine called x')).toBe('no machine called x')
  })
})

describe('a [session] line in a chat answer', () => {
  it('shows who opens where, without the prompt', () => {
    const text = 'Both are ready.\n\n[session] {"machine": "homebox", "name": "ancr-1-s1", "branch": "matan/s1", "base": "matan/idea", "prompt": "You build slice S1.\\n\\nRULES: never merge."}\n\nDone.'
    expect(readableSessionLines(text)).toBe('Both are ready.\n\n→ Opens session **ancr-1-s1** on homebox: branch `matan/s1` from `matan/idea`\n\nDone.')
  })

  it('drops a bare [session] mark', () => {
    expect(readableSessionLines('Here.\n\n[session]')).toBe('Here.\n')
  })

  it('reads the message out of a herdr error the app reported', () => {
    expect(readableSessionLines('The app: Could not open w-s1: {"error":{"code":"x","message":"fatal: invalid reference"},"id":"y"}')).toBe('The app: Could not open w-s1: fatal: invalid reference')
  })

  it('leaves a line that is not a valid session as it is', () => {
    expect(readableSessionLines('[session] {broken')).toBe('[session] {broken')
  })
})

describe('the word on the work page', () => {
  it('calls a ticket split into slices a project', () => {
    expect(kindWord('ticket', 22)).toBe('Project')
    expect(kindWord('ticket', 0)).toBe('Ticket')
    expect(kindWord('alert', 0)).toBe('Alert')
  })
})
