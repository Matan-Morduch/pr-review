// Flow "An idea becomes a feature": one scene here for each scene of the flow player.
import { answers, changeWorld, json, outward } from '../answers.mjs'
import { startFlow } from './scene.mjs'

const idea = (change, open) => ({ title: 'Weekly digest of merged fixes', problem: 'Product does not see which bugs got fixed each week.', keep: [], change: [change], open })
const option = (key, label) => ({ key, label, detail: '' })
const question = (id, text, options) => ({ id, question: text, why: '', options: options.map((label, at) => option(String(at + 1), label)), recommended: '1', evidence: '', board: null })
answers([
  { match: 'Step: create the Linear ticket', text: json('Created ANCR-9310. This is a feature now.', { created: 'ANCR-9310' }) },
  { match: 'Step: draft the Linear ticket', text: json('The draft is ready.', { ticket: { title: 'Weekly digest of merged fixes', description: 'Every Friday at 16:00, post the bugs with a ticket that merged this week to #product-updates.' } }) },
  { match: 'every open point into a decision card', text: json('Two points are open.', { idea: idea('Every Friday at 16:00: one line per fix, with ticket links', ['Where it goes', 'Which fixes count']), questions: [question('i1', 'Where does the digest go?', ['#product-updates in Slack', 'An email to product']), question('i2', 'Which fixes count?', ['Bugs with a ticket only', 'Every merged fix PR'])] }) },
  { match: 'Option 1: #product-updates', text: json('Both answers are in the page.', { questions: [] }) },
  { match: 'Friday afternoon', text: json('Added to the page under Shape.', { idea: idea('Every Friday at 16:00: one line per fix, with ticket links', ['Where it goes', 'Which fixes count']) }) },
  { match: 'Here is my idea', text: json('Got it. I started the idea page. Who reads it, and where should it go?', { idea: idea('A short list of merged fixes with ticket links', ['Where it goes', 'Who it covers']) }) },
  { match: 'Step: (read|understand)', delayMs: 6000, text: json('Read the ticket.', { understand: { summary: 'A weekly digest of merged fixes for product.', parts: [], edgeCases: [], unclear: [] } }) },
])
const { page, scene, see, go, api, finish } = await startFlow('idea')
const next = page.locator('.sf-next')
const head = page.locator('.sf-item-head')
const dialog = page.getByRole('dialog')
const page_ = page.getByLabel('Idea so far')
const chat = page.getByLabel('Conversation')
const until = async (what, check) => {
  for (let tries = 0; tries < 80; tries += 1) {
    if (await check()) return
    await page.waitForTimeout(250)
  }
  throw new Error(`Did not happen: ${what}`)
}
const work = async () => (await api(`/work/item?id=${(await api(`/item?id=${new URL(page.url()).searchParams.get('item')}`)).item.workId}`))
let session = ''

await scene('New…: a question looks like something to talk about', async () => {
  await go('/?at=work')
  await page.getByRole('button', { name: 'New…' }).first().click()
  await dialog.getByRole('textbox', { name: 'What should Claude work on?' }).fill('Weekly digest of merged fixes, for product')
  await see(/This looks like a task/, dialog)
  await dialog.getByRole('button', { name: 'Just talk', exact: true }).click()
  await see(/It builds nothing/, dialog)
  await dialog.getByRole('button', { name: 'Start', exact: true }).click()
  await page.waitForURL(/item=work/)
})
await scene('You talk on the right; Claude keeps "Idea so far" on the left', async () => {
  await page_.getByText('Product does not see which bugs got fixed each week.').waitFor({ timeout: 20_000 })
  await see('Next: you, keep talking, or ask for the questions to settle', next)
  await see('nobody is building yet', next)
  await see('no ticket yet', head)
  await see(/Who reads it, and where should it go/, chat)
})
await scene('A detail in the chat changes the Shape line by itself', async () => {
  await page.getByLabel('Message').fill('Friday afternoon, one line per fix.')
  await page.getByRole('button', { name: 'Send', exact: true }).click()
  await page_.getByText(/Every Friday at 16:00/).waitFor({ timeout: 20_000 })
})
await scene('The open points become decision cards', async () => {
  await next.getByRole('button', { name: 'List the questions to settle' }).click()
  await page.getByRole('radio', { name: /#product-updates in Slack/ }).click({ timeout: 20_000 })
  await page.getByRole('radio', { name: /Bugs with a ticket only/ }).click()
  await page.locator('.sf-track li[aria-current]').getByText('Decide').waitFor()
  await next.getByRole('button', { name: 'Write answers (2)' }).click()
})
await scene('Draft ticket writes it from the page and your answers; nothing is sent', async () => {
  await next.getByRole('button', { name: 'Draft ticket' }).click({ timeout: 20_000 })
  await see('read the ticket draft', next)
  if (outward().some((entry) => entry.to === 'linear' || /Step: create the Linear/.test(entry.prompt ?? ''))) throw new Error('something was sent')
})
await scene('The draft is yours to edit, and the edit survives a reload', async () => {
  await next.getByRole('button', { name: 'Open the draft' }).click()
  await see('Nothing is sent yet.', dialog)
  const text = dialog.getByLabel('Description')
  await text.fill(`${await text.inputValue()} Skip the post when the week has no fixes.`)
  await page.reload()
  await next.getByRole('button', { name: 'Open the draft' }).click()
  if (!(await text.inputValue()).includes('Skip the post')) throw new Error('the edit is gone')
  await dialog.getByRole('button', { name: 'Create in Linear…' }).click()
})
await scene('The app asks once more before it writes to Linear', async () => {
  await see('Create a ticket in Linear?', dialog)
  await see(/writes outside the app/, dialog)
  session = (await work()).sessionId
  changeWorld((world) => world.tickets.push({ id: 'ANCR-9310', title: 'Weekly digest of merged fixes', state: 'Todo', createdAt: new Date().toISOString() }))
  await dialog.getByRole('button', { name: 'Yes, create it' }).click()
})
await scene('The same item becomes a feature: same chat, same branch', async () => {
  await head.getByText('Feature', { exact: true }).waitFor({ timeout: 20_000 })
  await see('ANCR-9310', head)
  await chat.getByRole('button', { name: /earlier messages$/ }).click()
  await see('Friday afternoon, one line per fix.', chat)
  const shown = new URL(page.url()).search
  await page.getByRole('button', { name: 'More for this item' }).click()
  await page.getByRole('link', { name: /^History \(\d+\)$/ }).click()
  await see('Became a feature, ANCR-9310', page.getByRole('list', { name: 'Timeline' }))
  await go(`/${shown}`)
  const now = await work()
  if (now.sessionId !== session) throw new Error('the conversation changed')
  const sent = outward().filter((entry) => /Step: create the Linear/.test(entry.prompt ?? ''))
  if (sent.length !== 1 || !sent[0].prompt.includes('Skip the post')) throw new Error(`${sent.length} tickets, or without the edit`)
})
await scene('From here it is the feature flow: Understand runs by itself', async () => {
  await until('Understand starts', async () => (await work()).step?.name === 'understand' || (await work()).understand !== null)
  await see(/Next by itself|What Claude understood/)
})
await finish()
