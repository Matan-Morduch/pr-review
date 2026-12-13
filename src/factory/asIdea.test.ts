import { expect, test } from 'vitest'
import { emptyWork } from '../work/work'
import { asIdea } from './asIdea'

test('an alert becomes an idea with the same conversation, and what was found goes along', () => {
  const alert = { summary: 'Sync stops for two connections', confidence: 'sure' as const, timeline: [], cause: 'The job skips them', checked: '', next: 'idea' as const, reply: '', slug: 's' }
  const idea = asIdea({ ...emptyWork('w-aaaaaaaa', 'alert', 'vm', ''), sessionId: 's-1', started: true, ticket: 'AB-9', alert, messages: [{ role: 'claude', text: 'Found it', at: '' }] }, 'now')
  expect(idea).toMatchObject({ kind: 'idea', sessionId: 's-1', started: true, ticket: null, alert: null, notes: 'Sync stops for two connections\nCause: The job skips them' })
  expect(idea.messages).toHaveLength(1)
  expect(idea.links.at(-1)?.url).toContain('AB-9')
})
