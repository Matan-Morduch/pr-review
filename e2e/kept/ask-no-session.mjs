import { answers, machinesFull } from '../answers.mjs'
import { startFlow } from '../factory/scene.mjs'

answers([
  { match: 'Why is part1 here', text: 'It keeps the old fallback until part 5 lands.' },
  { match: 'What does this PR change', text: 'It adds the second payment fallback.' },
])
const { page, scene, see, go, finish } = await startFlow('kept-ask-no-session')
const chip = page.getByText(/^Claude ·/).first()
const box = page.locator('.inline-comments .composer').first()

const askOnALine = async (text) => {
  await page.getByRole('button', { name: 'Files', exact: true }).first().click()
  await page.locator('.diff-row.diff-add').first().hover()
  await page.keyboard.press('c')
  await box.locator('textarea').fill(text)
  await box.getByRole('button', { name: /^Ask/ }).click()
}

await scene('With no machine free, a question on a line keeps its text and says why', async () => {
  machinesFull(true)
  await go('/?pr=14167')
  await chip.filter({ hasText: 'not started' }).waitFor({ timeout: 20_000 })
  await askOnALine('Why is part1 here?')
  await see(/Not sent: Claude could not start: No machine answers or has room/, box)
  if ((await box.locator('textarea').inputValue()) !== 'Why is part1 here?') throw new Error('the question was thrown away')
  await box.getByRole('button', { name: 'Retry' }).waitFor()
})
await scene('Once a machine has room, Retry starts a session and the question is answered', async () => {
  machinesFull(false)
  await box.getByRole('button', { name: 'Retry' }).click()
  await see('It keeps the old fallback until part 5 lands.')
  await chip.filter({ hasNotText: 'not started' }).waitFor({ timeout: 20_000 })
})
await scene('The Claude tab of a PR with no session takes a message and starts one', async () => {
  await go('/?pr=14168')
  await page.getByRole('button', { name: 'Claude', exact: true }).first().click()
  await see('Claude has not started on this PR yet.')
  const message = page.locator('.console-input textarea')
  await message.fill('What does this PR change?')
  await page.locator('.console-input').getByRole('button', { name: /^Send/ }).click()
  await see('It adds the second payment fallback.')
  if ((await message.inputValue()) !== '') throw new Error('the sent message stayed in the box')
})
await scene('On a PR whose project lead has a session, the question goes to a fork of the lead', async () => {
  await go('/?pr=14739')
  await chip.filter({ hasText: 'not started' }).waitFor({ timeout: 20_000 })
  await askOnALine('Why is part1 here, after the lead?')
  await see('It keeps the old fallback until part 5 lands.')
})
await finish()
