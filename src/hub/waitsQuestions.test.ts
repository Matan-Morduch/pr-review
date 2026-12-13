import { expect, test } from 'vitest'
import { applyCheck, checkPrompt, newWait, questionsWait } from './waits'

const now = new Date('2026-12-13T10:00:00.000Z')
const later = new Date('2026-12-13T12:00:00.000Z')
const link = (id: number) => `https://x.slack.com/archives/C1/p${id}`
const asked = [{ question: 'Partly paid?', thread: link(1) }, { question: 'Who gets the email?', thread: link(2) }]
const reply = (text: string, label = 'other') => ({ who: 'Noa', at: '2026-12-13T11:00:00.000Z', text, label })

test('posted questions become one wait that reads every thread', () => {
  const wait = questionsWait(null, 'AB-1', asked, now)
  expect(wait).toMatchObject({ ticket: 'AB-1', reason: 'Product answers 2 questions', state: 'waiting' })
  expect(checkPrompt([wait])).toContain(link(2))
})
test('it ends when each question has a reply', () => {
  const wait = questionsWait(null, 'AB-1', asked, now)
  const [half] = applyCheck([wait], [{ thread: link(1), replies: [reply('No')] }], later)
  expect(half.state).toBe('waiting')
  expect(checkPrompt([half])).not.toContain(link(1))
  const [over] = applyCheck([half], [{ thread: link(2), replies: [reply('Both')] }], later)
  expect(over).toMatchObject({ state: 'answered', questions: [{ reply: { text: 'No' } }, { reply: { text: 'Both' } }] })
})
test('a question back needs you at once', () => {
  const [over] = applyCheck([questionsWait(null, 'AB-1', asked, now)], [{ thread: link(1), replies: [reply('Which invoices?', 'question')] }], later)
  expect(over.state).toBe('answered')
})
test('a wait you started yourself is kept', () => {
  const mine = newWait('AB-1', 'Copy from support', link(9), 7, now)
  const both = questionsWait(mine, 'AB-1', asked, later)
  expect(both).toMatchObject({ reason: 'Copy from support', thread: link(9), since: mine.since })
  expect(both.questions).toHaveLength(2)
})
