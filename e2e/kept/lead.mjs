import { answers } from '../answers.mjs'
import { startFlow } from '../factory/scene.mjs'

answers([
  { match: 'Answer from the session of #14737', text: 'Good, so S3 only needs the demo mailbox.' },
  { match: 'Message from the orchestrator of project', delayMs: 800, text: 'The test needs the demo mailbox.' },
  { match: 'What would you do now', text: 'Ask S3, and close the first bug.\n<send-to-pr number="14737">Why was the email test skipped?</send-to-pr>\n<linear-comment ticket="ANCR-5737">The return flow is in review.</linear-comment>\n<run-as-you cwd="/tmp" why="shows that a command runs">echo ran as you</run-as-you>' },
  { match: 'Take your time', delayMs: 60_000, text: 'Done.' },
])
const { page, scene, go, finish } = await startFlow('kept-lead')
const chat = page.getByLabel('Chat with Claude')
const ask = (name) => chat.getByRole('region', { name })
const say = async (text) => {
  await page.getByLabel('Message').fill(text)
  await chat.getByRole('button', { name: 'Send', exact: true }).click()
}

await scene('What the lead proposes stands under its answer, each with its own button', async () => {
  await go('/?item=feature:ANCR-5737')
  // With Autopilot on the app sends messages between sessions by itself.
  await page.getByRole('button', { name: /^Autopilot of ANCR-5737:/ }).click()
  await page.getByRole('dialog').getByRole('radio', { name: /^Off/ }).check()
  await page.getByRole('dialog').getByRole('button', { name: 'Save' }).click()
  await page.getByRole('dialog').getByText('Preview').waitFor({ state: 'hidden' })
  await page.getByRole('dialog').getByRole('button', { name: 'Done' }).click()
  await say('What would you do now?')
  await ask('For the session of #14737').waitFor({ timeout: 30_000 })
  await ask('Comment on ANCR-5737 in Linear').waitFor()
  await ask('Run as you: shows that a command runs').getByText('echo ran as you').waitFor()
})
await scene('A message for the session of a PR is sent, and its answer goes back to the lead', async () => {
  await ask('For the session of #14737').getByRole('button', { name: 'Send to #14737' }).click()
  await ask('For the session of #14737').getByText('· answered', { exact: true }).waitFor({ timeout: 30_000 })
  await ask('For the session of #14737').getByRole('button', { name: 'Give the answer to the lead' }).click()
  await chat.getByText('Good, so S3 only needs the demo mailbox.').waitFor({ timeout: 30_000 })
})
await scene('A comment is posted after your click', async () => {
  await ask('Comment on ANCR-5737 in Linear').getByRole('button', { name: 'Post the comment' }).click()
  await ask('Comment on ANCR-5737 in Linear').getByText('· finished').waitFor({ timeout: 20_000 })
})
await scene('A command asks once more, then shows what it printed', async () => {
  const command = ask('Run as you: shows that a command runs')
  await command.getByRole('button', { name: 'Run it for me' }).click()
  await command.getByRole('button', { name: 'Yes, run it' }).click()
  await command.getByText('Output · exit 0').waitFor({ timeout: 30_000 })
})
await scene('A message that waits can be taken back, and Stop keeps what you are writing', async () => {
  await chat.getByText('Working…').waitFor({ state: 'hidden', timeout: 30_000 }).catch(() => undefined)
  await page.waitForTimeout(1500)
  await say('Take your time')
  await chat.getByRole('button', { name: 'Stop' }).waitFor({ timeout: 20_000 })
  await say('And one thing more')
  await chat.getByText('waits for its turn').waitFor()
  await chat.getByRole('button', { name: 'Delete' }).click()
  await chat.getByText('waits for its turn').waitFor({ state: 'hidden' })
  await page.getByLabel('Message').fill('half written')
  await chat.getByRole('button', { name: 'Stop' }).click()
  await chat.getByRole('button', { name: 'Stop' }).waitFor({ state: 'hidden', timeout: 20_000 })
  if ((await page.getByLabel('Message').inputValue()) !== 'half written') throw new Error('Stop threw your text away')
})
await finish()
