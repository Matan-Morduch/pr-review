import { answers, changeData } from '../answers.mjs'
import { startFlow } from '../factory/scene.mjs'

const minutesAgo = (minutes) => new Date(Date.now() - minutes * 60_000).toISOString()
changeData('anchor-g__mono__14737.review.json', (review) => {
  review.commentChats = {
    1: [
      { role: 'me', text: 'We renamed that event last month, check what reads it.', at: minutesAgo(30) },
      { role: 'claude', text: 'Only the export job reads the old name.\n\n- **What is still open:** the remaining choice is to keep the old name for the export or rename it there too.', at: minutesAgo(29) },
    ],
  }
})
answers([{ match: 'continues my review comment 1[\\s\\S]*Me: rename it in the export too', text: 'Then the activity log uses the new name everywhere, and the export reads the new name too.' }])

const { page, scene, see, gone, go, finish } = await startFlow('kept-discussed-question')
const bar = page.getByRole('region', { name: 'State of this PR' })
const card = page.getByRole('region', { name: 'Replies from Claude' })
const discussed = card.getByRole('group', { name: 'Discussed, not answered' })

await scene('A question you talked about says so, and shows what Claude asks now', async () => {
  await go('/?pr=14737')
  await see('Question discussed, not answered', bar)
  await see('1 question discussed, not answered yet', card)
  await see('You discussed this (2 messages) and did not answer yet', discussed)
  await see('the remaining choice is to keep the old name for the export or rename it there too.', discussed)
  if ((await discussed.getByRole('button', { name: 'Answer with this conversation' }).count()) !== 0) throw new Error('a conversation that ends on a question cannot be the answer')
  await gone('Should the activity log keep the old event name for returned invoices?', card)
})
await scene('The first question and the conversation unfold', async () => {
  await card.getByRole('button', { name: /^Show the first question and the conversation \(2 messages\)/ }).click()
  await see('Should the activity log keep the old event name for returned invoices?', card)
  await see('Only the export job reads the old name.', card)
})
await scene('Answer… goes to the box, and an answer Claude gives there ends the open question', async () => {
  await discussed.getByRole('button', { name: 'Answer…' }).click()
  const box = card.locator('.composer textarea').first()
  if (!(await box.evaluate((element) => element === document.activeElement))) throw new Error('Answer… did not focus the box')
  await box.fill('rename it in the export too')
  await card.locator('.composer').getByRole('button', { name: /^Ask/ }).click()
  await see('the export reads the new name too.', card)
  await see('You discussed this (4 messages) and did not answer yet', discussed)
  await discussed.getByRole('button', { name: 'Answer with this conversation' }).waitFor()
})
await scene('Answer with this conversation queues the answer for Send review', async () => {
  await discussed.getByRole('button', { name: 'Answer with this conversation' }).click()
  await see('We settled this in our conversation on this comment', card)
  await see('All 1 answer written', card)
  await gone('Question discussed, not answered', bar)
  await bar.getByRole('button', { name: 'Send review (1)' }).waitFor()
})
await finish()
