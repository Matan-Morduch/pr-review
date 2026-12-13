import { expect, it } from 'vitest'
import { handoverMessage, sendTextOf } from './sendText'

it('a hand-over shows the message as it will be sent', () => {
  const message = handoverMessage('AB-9', 'The total ignores the discount.', 'Dana Frontend', 'https://linear.app/x/issue/AB-9')
  expect(message).toBe('Hi Dana, can you take AB-9? It is a frontend bug.\n\nWhat I found: The total ignores the discount.\n\nhttps://linear.app/x/issue/AB-9')
  expect(sendTextOf({ type: 'job', request: { kind: 'handover', subject: 'AB-9', input: { bug: 'AB-9', to: 'Dana Frontend', message } } })).toEqual({ where: 'Slack direct message to Dana Frontend, and the finding as a comment on AB-9', text: message })
})

it('says so when Claude still writes the words', () => {
  expect(sendTextOf({ type: 'job', request: { kind: 'handover', subject: 'AB-9', input: { bug: 'AB-9', summary: 'The total is wrong' } } })).toMatchObject({ text: 'The total is wrong', note: 'Claude writes the message from this finding when it goes out.' })
  expect(sendTextOf({ type: 'job', request: { kind: 'ticket', subject: 'x', input: { title: 'Blank page', detail: 'On the second return' } } })).toMatchObject({ where: 'New ticket in Linear: Blank page', text: 'Blank page\n\nOn the second return' })
  expect(sendTextOf({ type: 'comment', ticket: 'AB-9', body: 'Checked on demo', job: 'j' })).toEqual({ where: 'Comment on AB-9 in Linear', text: 'Checked on demo' })
})
