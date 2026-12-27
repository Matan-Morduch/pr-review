import { expect, test } from 'vitest'
import { failureLine } from './jobs'
import { inPlainWords } from './failureWords'

test('a dropped connection to the machine is said in plain words', () => {
  expect(inPlainWords('Claude on dev-vm exited with code 255 before finishing: client_loop: send disconnect: Broken pipe')).toBe('the connection to dev-vm broke before Claude finished')
  expect(inPlainWords('Claude on This Mac exited with code 255 before finishing: Broken pipe')).toBe('the connection to This Mac broke before Claude finished')
  expect(inPlainWords('client_loop: send disconnect: Broken pipe')).toBe('the connection to the machine broke before Claude finished')
  expect(failureLine('WARNING: x\nClaude on homebox exited with code 255 before finishing: Connection reset by peer')).toBe('the connection to homebox broke before Claude finished')
})

test('anything else stays as Claude or the machine said it', () => {
  expect(inPlainWords('Claude on dev-vm exited with code 1 before finishing: the tests failed')).toBe('Claude on dev-vm exited with code 1 before finishing: the tests failed')
  expect(inPlainWords('ssh: connect to host dev-vm timed out')).toBe('ssh: connect to host dev-vm timed out')
})
