import { expect, it } from 'vitest'
import { type QueuedJob, queueOrder } from './queue'

const chat: QueuedJob = { id: 'c1', kind: 'chat', prompt: 'hi', text: 'hi' }
const order = { typesFirst: false, reason: 'first order' }

it('an order pressed while Claude is busy waits in the queue as Prepare the review', () => {
  expect(queueOrder([chat], order, 'o1')).toEqual([chat, { id: 'o1', kind: 'order', prompt: '', text: 'Prepare the review', order }])
})

it('pressing Order again while one waits changes that order instead of queueing a second', () => {
  const again = { typesFirst: true, reason: 'again' }
  expect(queueOrder(queueOrder([], order, 'o1'), again, 'o2')).toEqual([{ id: 'o1', kind: 'order', prompt: '', text: 'Prepare the review', order: again }])
})
