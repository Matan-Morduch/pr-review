import { expect, it } from 'vitest'
import { commandsOf } from './commands'
import { matchesOf } from './palette'

const found = (typed: string) => matchesOf(commandsOf([{ ticket: 'ANCR-1' }]), typed).map((entry) => entry.title)

it('finds what the old pages had a button for', () => {
  expect(found('sync')).toContain('Read GitHub and Linear again now')
  expect(found('alert channels')).toContain('Read the alert channels now')
  expect(found('improvement scan')).toEqual(['Look for requests in Slack · ANCR-1'])
  expect(found('linear key')).toContain('Settings › Integrations')
  expect(found('shortcuts')).toEqual(['Settings › Keyboard'])
})
