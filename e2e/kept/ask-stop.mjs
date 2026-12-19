import { answers } from '../answers.mjs'
import { startFlow } from '../factory/scene.mjs'

answers([
  { match: 'Why is this line here', text: 'It keeps the old fallback.' },
  { match: 'change nothing\\): try\\b', text: 'This answer comes too late.', delayMs: 60_000 },
  { match: 'Who calls this', text: 'A copy answers too late.', delayMs: 60_000 },
  { match: 'change nothing\\): ok\\?', text: 'Yes, it is fine.' },
])
const { page, scene, see, gone, go, finish } = await startFlow('kept-ask-stop')
const card = page.locator('.question-card').first()
const followUp = card.locator('.composer')

const askOnALine = async (row, text) => {
  await page.locator('.diff-row.diff-add').nth(row).hover()
  await page.keyboard.press('c')
  const box = page.locator('.inline-comments > .composer').first()
  await box.locator('textarea').fill(text)
  await box.getByRole('button', { name: /^Ask/ }).click()
}

await scene('A question on a line is answered', async () => {
  await go('/?pr=14740')
  await page.getByRole('button', { name: 'Files', exact: true }).first().click()
  await askOnALine(0, 'Why is this line here?')
  await see('It keeps the old fallback.', card)
})
await scene('Escape in the follow-up box sends nothing', async () => {
  await followUp.locator('textarea').fill('try')
  await followUp.locator('textarea').press('Escape')
  await page.waitForTimeout(800)
  if ((await card.locator('.chat-me').count()) !== 1) throw new Error('Escape sent the message')
})
await scene('A three-letter follow-up is sent, and the answer can be stopped', async () => {
  await followUp.getByRole('button', { name: /^Ask/ }).click()
  await see('Claude is answering…', card)
  await card.getByRole('button', { name: 'Stop', exact: true }).waitFor()
})
await scene('A question asked while the session is busy goes to a copy, and that can be stopped too', async () => {
  await askOnALine(1, 'Who calls this?')
  const other = page.locator('.question-card', { hasText: 'Who calls this?' })
  await see('A copy of Claude is answering; the session works on.', other)
  await other.getByRole('button', { name: 'Stop', exact: true }).click()
  await see('· Stopped', other)
  await gone('A copy of Claude is answering; the session works on.', other)
})
await scene('Stop ends the answer: the message says Stopped and can be removed', async () => {
  await card.getByRole('button', { name: 'Stop', exact: true }).click()
  await see('· Stopped', card)
  await gone('Claude is answering…', card)
  if ((await card.getByRole('button', { name: 'Remove' }).count()) !== 1) throw new Error('only the unanswered message may be removed')
})
await scene('Remove takes the message back, the rest of the thread stays, and the box works again', async () => {
  await card.getByRole('button', { name: 'Remove' }).click()
  await gone('· Stopped', card)
  await see('It keeps the old fallback.', card)
  await followUp.locator('textarea').fill('ok?')
  await followUp.getByRole('button', { name: /^Ask/ }).click()
  await see('Yes, it is fine.', card)
  if ((await card.getByRole('button', { name: 'Remove' }).count()) !== 0) throw new Error('an answered message offers Remove')
})
await finish()
