import { readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { answers } from '../answers.mjs'
import { startFlow } from '../factory/scene.mjs'

answers([{ match: 'What did you check', text: 'The logs and the code.' }, { match: 'still open', text: 'Two bugs are open.\n{"summary": "Two bugs are open"}' }])
const file = path.join(process.env.E2E_SANDBOX, 'data', 'waits.json')
const wait = (over) => {
  const stored = JSON.parse(readFileSync(file, 'utf8'))
  writeFileSync(file, JSON.stringify({ ...stored, waits: stored.waits.map((entry) => ({ ...entry, ...over })) }))
}
const { page, scene, see, go, goWork, finish } = await startFlow('kept-small')
const dialog = page.getByRole('dialog')
const command = async (typed, title) => {
  await page.keyboard.press('Meta+KeyK')
  await page.getByRole('combobox').fill(typed)
  await page.getByRole('option', { name: title }).click()
}
const more = async (name) => {
  await page.getByRole('button', { name: 'More for this item' }).click()
  await page.getByRole('button', { name }).click()
}

await scene('⌘K reads the alert channels, and GitHub and Linear, now', async () => {
  await goWork()
  await page.getByRole('heading', { name: 'Work' }).waitFor()
  await command('alert channels', /Read the alert channels now/)
  await see(/Claude reads the alert channels/)
  await command('sync', /Read GitHub and Linear again now/)
  await see('The list is up to date.')
})
await scene('⌘K looks for requests in the channel of a project', async () => {
  await command('requests 5737', /Look for requests in Slack · Return an ad-hoc invoice/)
  await see(/Claude reads the channel/)
})
await scene('A row is snoozed until any time in the next 7 days', async () => {
  await page.getByRole('button', { name: /^More for Ready to review · #13839/ }).click()
  await page.getByRole('button', { name: 'Snooze until…' }).click()
  await dialog.getByRole('group', { name: 'Snooze for' }).getByRole('button', { name: '7 days' }).click()
  await see('Snoozed: 7 days.')
})
await scene('A wait has its own number of days, and can be changed', async () => {
  await go('/?item=feature:ANCR-8725')
  await more('Wait for an answer…')
  await dialog.getByLabel('What you wait for').fill('Legal confirms the text')
  await dialog.getByLabel('Days without an answer').fill('3')
  await dialog.getByRole('button', { name: 'Wait', exact: true }).click()
  await dialog.waitFor({ state: 'hidden' })
  await more('Wait for an answer…')
  await dialog.getByRole('button', { name: 'Change…' }).click()
  if ((await dialog.getByLabel('What you wait for').inputValue()) !== 'Legal confirms the text') throw new Error('the reason is gone')
})
await scene('Without a thread the ping is yours to copy', async () => {
  wait({ state: 'timeout', thread: null, ping: 'Any news on this?', until: new Date(Date.now() - 60_000).toISOString() })
  await go('/?item=feature:ANCR-8052')
  await more('Wait for an answer…')
  await dialog.getByText(/There is no thread/).waitFor()
  await dialog.getByRole('button', { name: 'Copy the text' }).waitFor()
  if (await dialog.getByRole('button', { name: 'Send the reminder' }).count()) throw new Error('it offers to send without a thread')
})
await scene('A pull request is pinned from its own page', async () => {
  await go('/?pr=13839')
  await page.getByRole('button', { name: 'Pin', exact: true }).click()
  await goWork()
  await page.locator('[data-pin] a[title^="#13839 "]').getByText('testbodyrepo 3/3').waitFor()
})
await scene('The sidebar hides and comes back, also after a reload', async () => {
  const places = page.getByRole('navigation', { name: 'Places' })
  await page.keyboard.press('Meta+KeyB')
  await places.waitFor({ state: 'hidden' })
  await page.reload()
  await page.getByRole('button', { name: 'Places' }).click()
  await places.waitFor()
})
await scene('A project says in Work that it is a production issue', async () => {
  await go('/?item=feature:ANCR-6668')
  await page.getByRole('button', { name: 'Change the tag' }).click()
  await dialog.getByLabel(/Tag/).selectOption({ label: 'Production issue' })
  await dialog.getByRole('button', { name: 'Save' }).click()
  await dialog.waitFor({ state: 'hidden' })
  await go('/?at=work')
  await page.getByRole('button', { name: 'Show open', exact: true }).click()
  await page.locator('.sf-inbox li', { hasText: 'Anchorlint: test bodies' }).getByText('Production issue').waitFor()
})
await scene('A finished run is messaged with one Send, no Ask now', async () => {
  await go('/?item=feature:ANCR-5737')
  await more('Run…')
  await dialog.locator('li', { hasText: 'What is still open' }).getByRole('button', { name: 'Run' }).click()
  await go('/?at=activity&view=history')
  await page.locator('li', { hasText: /still open.*finished/ }).getByRole('button', { name: 'Open' }).first().click({ timeout: 30_000 })
  await page.getByLabel('Message this run').fill('What did you check?')
  await dialog.getByRole('button', { name: 'Send', exact: true }).waitFor()
  if ((await dialog.getByRole('button', { name: /^Ask now/ }).count()) !== 0) throw new Error('Ask now shows on a finished run')
})
await scene('The answer of a job is read from the timeline of its item', async () => {
  await go('/?at=activity&view=history&history=feature:ANCR-5737')
  await page.getByRole('button', { name: 'Read the answer: Report what is still open' }).first().click()
  await dialog.getByText('Two bugs are open.').waitFor()
})
await scene('A ticket the app does not know can be started or tracked, and a sub-ticket opens its project', async () => {
  await command('ANCR-4444', /Open ANCR-4444/)
  await see('ANCR-4444 is not here yet')
  await page.getByRole('button', { name: 'Track it…' }).click()
  if ((await dialog.getByRole('textbox').first().inputValue()).trim() !== 'ANCR-4444') throw new Error('the ticket is not filled in')
  await dialog.getByRole('button', { name: 'Track ANCR-4444' }).waitFor()
  await page.keyboard.press('Escape')
  await command('ANCR-5790', /Open ANCR-5790/)
  await page.getByRole('heading', { name: 'Return an ad-hoc invoice' }).waitFor()
})
await scene('The old list of alerts is Work with only bugs and alerts', async () => {
  await go('/?start=1&tab=alerts')
  const list = page.getByRole('list', { name: 'Other' })
  await list.getByText(/Agreement PDF render failed/).waitFor()
  await see(/#production · /, list)
  if (await page.locator('.sf-inbox').getByText(/Ready to review/).count()) throw new Error('a pull request is among the alerts')
})
await scene('Run… says when each job last ran', async () => {
  await go('/?item=feature:ANCR-8725')
  await page.getByRole('button', { name: 'More for this item' }).click()
  await page.getByRole('button', { name: 'Run…' }).click()
  await see(/never run|last run /, page.getByRole('dialog'))
})
await scene('Text sizes on this device reach the new pages', async () => {
  const size = (part) => page.locator(part).first().evaluate((element) => parseFloat(getComputedStyle(element).fontSize))
  await go('/?item=feature:ANCR-5737')
  const before = { side: await size('.sf-side > a'), chat: await size('.sf-chat'), item: await size('.sf-item-main') }
  await go('/?at=settings&section=device')
  await page.getByRole('button', { name: 'Show the size of each part' }).click()
  for (const name of ['Side panels', 'Conversations with Claude', 'Item pages']) await page.getByRole('button', { name: `Bigger: ${name}` }).click()
  await go('/?item=feature:ANCR-5737')
  const after = { side: await size('.sf-side > a'), chat: await size('.sf-chat'), item: await size('.sf-item-main') }
  for (const part of Object.keys(before)) if (!(after[part] > before[part])) throw new Error(`${part} stayed ${after[part]}px`)
})
await finish()
