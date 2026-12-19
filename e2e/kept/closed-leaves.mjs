// A closed and archived item leaves Blocked on you, Active and the Inbox count, also when a wait of it had timed out.
//   npx vite build && E2E_PORT=5411 node e2e/factory/run.mjs --kept closed-leaves
import { changeData } from '../answers.mjs'
import { startFlow } from '../factory/scene.mjs'

const { page, scene, go, api, finish } = await startFlow('closed-leaves', { width: 1440, height: 900 })
const dialog = page.getByRole('dialog')
const side = (label) => page.locator('.sf-projects').getByRole('list', { name: label, exact: true })
const sideRow = (label) => side(label).locator('li[data-project="ANCR-9078"]')
const until = async (what, check) => {
  for (let tries = 0; tries < 100; tries += 1) {
    if (await check()) return
    await page.waitForTimeout(250)
  }
  throw new Error(`Did not happen: ${what}`)
}
let before = 0

await scene('A wait on ANCR-9078 that nobody answered puts it in Blocked on you', async () => {
  await api('/waits', { ticket: 'ANCR-9078', reason: 'An answer on the ticket', thread: '', days: 7, onTicket: true }, 'PUT')
  changeData('waits.json', (data) => void data.waits.filter((wait) => wait.ticket === 'ANCR-9078').forEach((wait) => Object.assign(wait, { state: 'timeout', until: new Date(Date.now() - 60_000).toISOString() })))
  await until('the Inbox has the wait', async () => (await api('/inbox')).blocked.some((row) => row.key === 'wait:ANCR-9078'))
  before = (await api('/inbox')).count
  await go('/?item=bug:ANCR-9078')
  await sideRow('Blocked on you').waitFor({ timeout: 15_000 })
})

await scene('Closed as Not a bug and archived: gone from the sidebar, the Inbox and its count', async () => {
  await page.getByRole('button', { name: 'More for this item' }).click()
  await page.locator('.sf-menu-list').getByRole('button', { name: 'Close…', exact: true }).click()
  await dialog.getByRole('button', { name: 'Not a bug' }).click()
  await dialog.getByText('Archive the item').waitFor()
  await dialog.getByRole('button', { name: 'Close it' }).click()
  await page.locator('.sf-next').getByText('Closed · Not a bug').waitFor({ timeout: 20_000 })
  await until('the Inbox lost the wait', async () => {
    const inbox = await api('/inbox')
    return !inbox.blocked.some((row) => row.project === 'ANCR-9078') && inbox.count < before
  })
  await page.reload()
  await page.locator('.sf-projects h3').first().waitFor()
  for (const label of ['Blocked on you', 'Active']) if ((await sideRow(label).count()) > 0) throw new Error(`ANCR-9078 is still under ${label}`)
  if ((await api('/waits')).waits.some((wait) => wait.ticket === 'ANCR-9078')) throw new Error('the wait is still there after the close')
})

await finish()
