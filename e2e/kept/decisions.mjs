// Decisions of a feature: what you answered, newest first, from the ⋯ menu; and the same list goes to a new conversation.
import { writeFileSync } from 'node:fs'
import path from 'node:path'
import { outward } from '../answers.mjs'
import { startFlow } from '../factory/scene.mjs'
import { mustPick } from '../itemMenu.mjs'

const PROJECT = 'ANCR-5737'
const mark = (question, state, answer, at) => ({ project: PROJECT, job: 'dt', question, state, answer, at })
const marks = [mark('Should the empty page have a button?', 'answered', 'Yes, New return', '2026-12-28T08:00:00.000Z'), mark('Show the date in the email?', 'skipped', undefined, '2026-12-29T08:00:00.000Z')]
writeFileSync(path.join(process.env.E2E_SANDBOX, 'data', 'devtest-questions.json'), JSON.stringify({ marks }))

const { page, scene, see, go, finish } = await startFlow('kept-decisions')
const dialog = page.getByRole('dialog')

await scene('Merged PRs are one line that starts closed, and stays as you leave it', async () => {
  await go(`/?item=feature:${PROJECT}`)
  const fold = page.getByRole('button', { name: /merged.*every PR/ })
  await fold.waitFor()
  if ((await fold.getAttribute('aria-expanded')) !== 'false') throw new Error('the merged PRs start open')
  await fold.click()
  await page.reload()
  await fold.waitFor()
  if ((await fold.getAttribute('aria-expanded')) !== 'true') throw new Error('the choice was not kept')
  await fold.click()
})

await scene('Decisions lists what you answered, newest first', async () => {
  await mustPick(page, 'Decisions')
  await see('What you answered on this feature', dialog)
  await see('Yes, New return', dialog)
  const rows = await dialog.getByRole('list', { name: 'Decisions' }).locator('li').allInnerTexts()
  const skipped = rows.findIndex((row) => row.includes('Show the date in the email?'))
  const answered = rows.findIndex((row) => row.includes('Yes, New return'))
  if (skipped === -1 || answered === -1 || skipped > answered) throw new Error(`the list is ${rows.join(' | ')}`)
})

await scene('A new conversation gets the list with its first message', async () => {
  await dialog.getByRole('button', { name: 'Done' }).click()
  await mustPick(page, 'Start a new conversation')
  await see('It gets your decisions')
  await page.getByLabel('Message').fill('What is left?')
  await page.getByLabel('Chat with Claude').getByRole('button', { name: 'Send', exact: true }).click()
  let first = null
  for (let tries = 0; tries < 60 && !first; tries += 1) {
    first = outward().find((entry) => entry.to === 'claude' && /What is left\?$/.test(entry.prompt))
    if (!first) await page.waitForTimeout(250)
  }
  if (!first?.prompt.includes('Should the empty page have a button?\n  Yes, New return')) throw new Error('the new conversation did not get the decisions')
  if (!first.prompt.includes('To move a ticket to another state')) throw new Error('the new conversation did not get the full rules')
})

await finish()
