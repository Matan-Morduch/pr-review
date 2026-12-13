import { describe, expect, it } from 'vitest'
import { OPEN_SCRIPT } from '../../server/sessions'

describe('the script that opens a herdr session on a machine', () => {
  it('is valid JavaScript', () => {
    expect(() => new Function('require', 'INPUT', OPEN_SCRIPT)).not.toThrow()
  })

  it('sends the prompt only after Claude is ready, and removes the session when it is not', () => {
    const start = OPEN_SCRIPT.indexOf("'agent', 'start'")
    const wait = OPEN_SCRIPT.indexOf("'wait-output'")
    const prompt = OPEN_SCRIPT.indexOf("'agent', 'prompt'")
    expect(start).toBeGreaterThan(0)
    expect(wait).toBeGreaterThan(start)
    expect(prompt).toBeGreaterThan(wait)
    expect(OPEN_SCRIPT).toContain("'worktree', 'remove', '--force', target")
  })
  it('fetches the base into origin/<base> even in a clone that tracks only master', () => {
    expect(OPEN_SCRIPT).toContain("'+refs/heads/' + INPUT.base + ':refs/remotes/origin/' + INPUT.base")
  })
})
