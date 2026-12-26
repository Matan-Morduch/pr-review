import { expect, it } from 'vitest'
import { commandsOf } from './commands'
import { matchesOf } from './palette'

const found = (typed: string) => matchesOf(commandsOf([{ ticket: 'ANCR-1', title: 'Late fees' }]), typed).map((entry) => entry.title)

it('finds what the old pages had a button for', () => {
  expect(found('sync')).toContain('Read GitHub and Linear again now')
  expect(found('alert channels')).toContain('Read the alert channels now')
  expect(found('improvement scan')).toEqual(['Look for requests in Slack · Late fees'])
  expect(found('requests ancr-1')[0]).toBe('Look for requests in Slack · Late fees')
  expect(found('linear key')).toContain('Settings › Integrations')
  expect(found('shortcuts')).toEqual(['Settings › Keyboard'])
  expect(found('pause all')).toEqual([])
  for (const words of ['autopilot', 'work hours', 'budget', 'daily limits', 'menu bar']) expect(found(words)).toContain('Settings › General')
})
