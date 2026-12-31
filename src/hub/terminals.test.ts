import { expect, it } from 'vitest'
import { answerText, choiceKind, GO_ON, lookOf, refuseText, sayText, terminalNow, terminalsOf } from './terminals'

const NOW = Date.parse('2026-12-31T12:00:00.000Z')
const reading = (agent: Record<string, unknown>) => ({ machines: ['vm'], terminals: terminalsOf('vm', [{ name: 's1', ...agent }]) })
const now = (agent: Record<string, unknown>) => terminalNow(reading(agent), { machine: 'vm', name: 's1' }, NOW)

it('a blocked terminal asks, with its questions and since when', () => {
  expect(now({ agent_status: 'blocked', ask: { id: 't1', at: '2026-12-30T17:47:00.000Z', questions: [{ question: 'Delete it?', options: [{ label: 'Yes', detail: 'Gone for good' }, { label: 'No' }] }] } })).toEqual({ state: 'asks', since: '2026-12-30T17:47:00.000Z', questions: [{ question: 'Delete it?', many: false, options: [{ label: 'Yes', detail: 'Gone for good' }, { label: 'No', detail: '' }] }], askId: 't1', about: null })
  expect(now({ agent_status: 'blocked', last_at: '2026-12-31T11:00:00.000Z' })).toEqual({ state: 'asks', since: '2026-12-31T11:00:00.000Z', questions: [], askId: null, about: null })
})

it('it counts as stopped only once it has been quiet for a while', () => {
  expect(now({ agent_status: 'done', last_at: '2026-12-31T11:50:00.000Z' })).toEqual({ state: 'working' })
  expect(now({ agent_status: 'idle', last_at: '2026-12-31T10:00:00.000Z' })).toEqual({ state: 'stopped', since: '2026-12-31T10:00:00.000Z' })
})

it('a missing terminal is closed only when its machine answered', () => {
  expect(terminalNow({ machines: ['vm'], terminals: [] }, { machine: 'vm', name: 's1' }, NOW)).toEqual({ state: 'closed' })
  expect(terminalNow({ machines: [], terminals: [] }, { machine: 'vm', name: 's1' }, NOW)).toEqual({ state: 'unknown' })
  expect(terminalNow(undefined, { machine: 'vm', name: 's1' }, NOW)).toEqual({ state: 'unknown' })
})

it('an answer is one line, and with several questions each answer names its question', () => {
  expect(answerText([{ question: 'Delete it?' }], ['Yes.\nBut keep the test'])).toContain(': Yes. But keep the test Go on with it')
  expect(answerText([{ question: 'Colour?' }, { question: 'Size?' }], ['Blue', 'Large'])).toContain('(1) Colour?: Blue (2) Size?: Large')
  expect(answerText([{ question: 'A?' }], ['x\ny'])).not.toContain('\n')
})

it('a choice that allows more than this once is never taken for a plain yes', () => {
  expect(['Type something else', 'Type something.', 'Chat about this', 'Tell Claude what to change'].map(choiceKind)).toEqual(['text', 'text', 'text', 'text'])
  expect(choiceKind('No, and tell Claude what to do differently')).toBe('no')
  const kinds = ['Yes', 'Yes, I trust this folder', "Yes, and don't ask again for: npm test", 'Yes, allow all edits during this session', 'Yes, and use auto mode', 'No', 'No, exit', 'Blue'].map(choiceKind)
  expect(kinds).toEqual(['once', 'once', 'more', 'more', 'more', 'no', 'no', 'other'])
})

it('reads what a machine answered about one conversation, also a broken answer', () => {
  expect(lookOf({ state: 'closed' })).toEqual({ state: 'closed' })
  expect(lookOf({})).toMatchObject({ state: 'unknown', said: '' })
  expect(lookOf({ state: 'asks', ask: null, screen: { id: 'x', text: 'Run it?', choices: ['Yes', 'No'] } })).toMatchObject({ ask: null, screen: { choices: ['Yes', 'No'], wanted: null, takesText: true } })
})

it('an empty message tells Claude to go on, a part until its pull request is open', () => {
  expect(sayText(' ', true)).toContain('pull request is open')
  expect(sayText('', false)).toBe(GO_ON)
  expect(sayText('Use the\nold table', true)).toBe('Use the old table')
  expect(refuseText('Keep it')).toContain('I said no')
})
