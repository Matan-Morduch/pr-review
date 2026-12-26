// Flow "A Slack alert to closed": one scene here for each scene of the flow player.
import { addPr, answers, changeWorld, json, outward } from '../answers.mjs'
import { startFlow } from './scene.mjs'

const found = { alert: { summary: 'The save of the payout settings fails.', why: 'The bank form sends the routing number as a number, so a leading 0 is dropped and the save fails.', confidence: 'sure', timeline: [], cause: 'BankForm.tsx:112', checked: '', next: 'ticket', area: 'frontend', reply: 'Fixed: the form keeps the leading 0 now.', slug: 'routing', actions: [], evidence: [], notChecked: '' } }
answers([
  { match: 'Step: investigate and assess', delayMs: 2500, text: json('Frontend, confident. Someone who owns this screen should take it.', found) },
  { match: 'Step: create the Linear ticket', text: json('Created ANCR-9141.', { created: 'ANCR-9141' }) },
  { match: 'Send it once, as a direct message', text: json('Sent.', { sent: 'https://sandbox.slack.com/archives/D1/p1700000000000999' }) },
  { match: 'Step: send the reply', text: json('Posted.', { sent: true }) },
])
const { page, scene, see, go, goWork, api, tick, finish } = await startFlow('alert')
const next = page.locator('.sf-next')
const dialog = page.getByRole('dialog')
const timeline = page.getByRole('list', { name: 'Timeline' })
const head = page.locator('.sf-item-head')
// The timeline is in Activity: History in ⋯ opens it for this item.
const history = async (check) => {
  const back = page.url()
  await page.getByRole('button', { name: 'More for this item' }).click()
  await page.getByRole('link', { name: /^History \(\d+\)$/ }).click()
  await check()
  await page.goto(back)
}

await scene('The app reads #production every hour, and an alert is a bug before any ticket', async () => {
  if (!(await api('/timers')).timers.some((timer) => timer.label === 'Read the alert channels')) throw new Error('no timer reads the alert channels')
  const { items } = await api('/items')
  const alert = items.find((item) => item.id.startsWith('bug:alert:'))
  if (alert?.kind !== 'bug' || alert.ticket !== null) throw new Error('the alert is not a bug item without a ticket')
})
await scene('It waits on Work under Other, and you open it', async () => {
  await goWork()
  const row = page.locator('[data-row]', { hasText: 'Agreement PDF render failed' })
  await see(/^Other · /)
  await see('New bug from Slack', row)
  await see(/#production · no ticket yet/, row)
  await row.getByRole('link', { name: 'Open' }).click()
  await page.waitForURL(/item=bug/)
  await see(/no ticket yet/, head)
  const tooltip = await head.locator('.sf-item-meta').getAttribute('title')
  if (!/from Slack #production/.test(tooltip ?? '')) throw new Error(`the head does not say where it came from: ${tooltip}`)
})
await scene('Claude looks into it on the machine for alerts, changes nothing, with 👀 on the alert', async () => {
  await page.getByRole('link', { name: 'Open the alert' }).waitFor()
  await page.getByRole('button', { name: 'Add a note for Claude…' }).click()
  await page.getByLabel('A note for Claude').fill('It started after the Tuesday deploy')
  await next.getByRole('button', { name: 'Look into it' }).click()
  await see(/Next by itself: look for the cause, without changing anything/, next)
  await see(/on anchor-mac/, next)
  await see(/adds 👀 to it first/, page.getByLabel('The alert'))
})
await scene('Frontend, confident: Fix it here, Hand over, or Not a bug', async () => {
  await see('Next: you, decide', next)
  if (!outward().some((entry) => /It started after the Tuesday deploy/.test(entry.prompt ?? ''))) throw new Error('the note did not go along')
  await see(/Claude suggests a ticket/, next)
  await see('The save of the payout settings fails.', page.getByLabel('The alert'))
  for (const name of ['Fix it here', 'Not a bug', 'Hand over', 'Draft a ticket']) await next.getByRole('button', { name }).waitFor()
  const cause = page.getByLabel('Cause', { exact: true })
  await see('frontend', cause)
  await see('Claude is sure', cause)
  await see(/leading 0 is dropped/, cause)
})
await scene('You press Hand over', async () => {
  await next.getByRole('button', { name: 'Hand over' }).click()
  await see('Create a Linear ticket', dialog)
})
await scene('The ticket and the message are shown first, and one confirm sends both', async () => {
  await dialog.getByLabel('Who').selectOption('Dana Frontend')
  await see('Hand over to Dana Frontend', dialog)
  if (outward().some((entry) => entry.to === 'linear' || /Step: create|direct message/.test(entry.prompt ?? ''))) throw new Error('something went out before the confirm')
  const message = dialog.getByLabel(/Message to Dana/)
  if (!(await message.inputValue()).startsWith('Hi Dana, the bank form')) throw new Error(await message.inputValue())
  await message.fill('Hi Dana, the payout settings crash when the routing number starts with 0. {ticket} has the cause.')
  changeWorld((world) => world.tickets.push({ id: 'ANCR-9141', title: 'Payout settings crash on save', state: 'In Progress', createdAt: new Date().toISOString() }, { id: 'ANCR-9143', title: 'Copy tweak', state: 'Todo', parent: 'ANCR-9141' }))
  await dialog.getByRole('button', { name: 'Create, assign and send' }).click()
  await dialog.getByRole('button', { name: 'Finish' }).waitFor({ timeout: 40_000 })
  const dm = outward().filter((entry) => /direct message/.test(entry.prompt ?? ''))
  if (dm.length !== 1 || !/ANCR-9141/.test(dm[0].prompt)) throw new Error(`${dm.length} messages went out`)
  await dialog.getByRole('button', { name: 'Finish' }).click()
})
await scene('The bug has its ticket and waits for Dana, in Close', async () => {
  await see('ANCR-9141', head)
  await see('Next: Dana, fixing ANCR-9141', next)
  await see(/the app watches the ticket and its PR/, next)
  await page.locator('.sf-track li[aria-current]').getByText('Close').waitFor()
  await history(async () => {
    await see('Assigned ANCR-9141 to Dana Frontend', timeline)
    await see('Slack message sent to Dana Frontend', timeline)
  })
})
await scene("Dana's fix merges, the app sees it and asks you to close", async () => {
  addPr(14802, 'Keep the leading 0 [ANCR-9141]', { head: 'dana-routing', author: 'dana-dev', state: 'MERGED', draft: false, mergedAt: new Date().toISOString() })
  changeWorld((world) => void (world.tickets.find((ticket) => ticket.id === 'ANCR-9141').prs = ['anchor-g/mono#14802']))
  await tick('handed-over')
  await see('Next: you, close it', next)
  await see(/fix #14802 is merged/, next)
  await next.getByRole('button', { name: 'Close…' }).click()
})
await scene('The Close sheet: how it ended, one row per write, the reply drafted', async () => {
  await see(/Ticket state checked just now: In Progress/, dialog)
  for (const name of ['Fixed', 'Not a bug', "Won't do"]) await dialog.getByRole('button', { name }).waitFor()
  for (const row of ['Reply in the alert thread', 'Move ANCR-9141 to Done', 'Cancel ANCR-9143', 'Archive the item']) await see(row, dialog)
  if (!(await dialog.getByLabel('The reply, posted as you').inputValue()).startsWith('Fixed: the form')) throw new Error('the reply is not drafted')
  await dialog.getByLabel('Cancel ANCR-9143').check()
  changeWorld((world) => void (world.failMoves = ['ANCR-9141']))
  await dialog.getByRole('button', { name: 'Close it' }).click()
})
await scene('The move failed and the rest worked: you retry only what failed', async () => {
  await dialog.getByRole('button', { name: 'Try the 1 that failed again' }).waitFor({ timeout: 40_000 })
  await see(/Failed · Linear did not move ANCR-9141/, dialog)
  await see('Posted', dialog)
  await see('Canceled', dialog)
  await see('after the rest', dialog)
  changeWorld((world) => void (world.failMoves = []))
  await dialog.getByRole('button', { name: 'Try the 1 that failed again' }).click()
})
await scene('The retry worked: closed and archived, every write on the timeline, Undo for the move', async () => {
  await dialog.getByRole('button', { name: 'Finish' }).click({ timeout: 40_000 })
  await see('Closed · Fixed', next)
  const replies = outward().filter((entry) => /Step: send the reply/.test(entry.prompt ?? ''))
  if (replies.length !== 1) throw new Error(`${replies.length} replies went out`)
  await history(async () => {
    const move = timeline.locator('li', { hasText: 'Moved ANCR-9141 to Done' })
    await move.getByRole('button', { name: 'Undo' }).waitFor()
    await see('Replied in the alert thread', timeline)
  })
})
await finish()
