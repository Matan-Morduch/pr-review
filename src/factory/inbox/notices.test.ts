import { expect, it } from 'vitest'
import { saidHere } from './notices'

const run = () => undefined

it('says what has no row in the Inbox', () => {
  expect(saidHere({ id: 'secure-address' })).toBe(true)
  expect(saidHere({ id: 'settings-not-saved' })).toBe(true)
  expect(saidHere({ id: 'machine:dev-vm', actions: [{ label: 'Sign in again', run }, { label: 'Check again', run }] })).toBe(true)
})
it('leaves out what is a row already', () => {
  expect(saidHere({ id: 'merge:a/b#1' })).toBe(false)
  expect(saidHere({ id: 'machine:dev-vm', actions: [{ label: 'Check again', run }] })).toBe(false)
  expect(saidHere({ id: 'job:1' })).toBe(false)
})
