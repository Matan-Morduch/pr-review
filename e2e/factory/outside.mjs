// Flow "A PR opened outside the app becomes an item": Track it, the sheet, and the item that carries it on.
import { outward } from '../answers.mjs'
import { startFlow } from './scene.mjs'

const { page, scene, see, go, api, finish } = await startFlow('outside')
const PR = 15381
const TICKET = 'ANCR-9687'
const dialog = page.getByRole('dialog')
let item = ''

await scene('A PR nothing tracks offers Track it, with its ticket found', async () => {
  await go(`/?pr=${PR}`)
  await page.getByRole('button', { name: `Track it (${TICKET})` }).waitFor({ timeout: 20_000 })
})

await scene('The sheet reads the ticket, picks Escalation and suggests the related project', async () => {
  await page.getByRole('button', { name: `Track it (${TICKET})` }).click()
  await see('Approve and pay', dialog)
  await see('CS Escalation', dialog)
  const pressed = await dialog.getByRole('group', { name: 'Kind' }).locator('[aria-pressed="true"]').innerText()
  if (pressed.trim() !== 'Escalation') throw new Error(`The kind is ${pressed}, not Escalation`)
  const under = await dialog.locator('select').inputValue()
  if (under !== 'ANCR-5737') throw new Error(`It suggests ${under || 'no project'}, not the related ANCR-5737`)
  await see('Starts at Review', dialog)
  await see(/the PR's own session on dev-vm becomes the item's/, dialog)
  await see(`An escalation never moves ${TICKET} by itself`, dialog)
})

await scene('Create it: the item has the PR and the same Claude, and nothing went out', async () => {
  const before = outward().length
  await dialog.getByRole('button', { name: 'Create it' }).click()
  await page.waitForURL(/item=work/, { timeout: 20_000 })
  item = decodeURIComponent(new URL(page.url()).searchParams.get('item') ?? '').replace(/^work:/, '')
  const work = await api(`/work/item?id=${item}`)
  if (work.kind !== 'alert' || work.ticket !== TICKET || !work.fix?.pr?.endsWith(`/pull/${PR}`) || work.project !== 'ANCR-5737') throw new Error(`The item is not the escalation fix: ${JSON.stringify({ kind: work.kind, ticket: work.ticket, fix: work.fix, project: work.project })}`)
  const session = (await api(`/review?ref=anchor-g/mono%23${PR}`)).review?.target?.sessionId
  if (!session || work.sessionId !== session) throw new Error('The item did not get the PR session')
  const sent = outward().slice(before).filter((entry) => entry.to === 'linear' || entry.to === 'slack' || entry.prompt)
  if (sent.length > 0) throw new Error(`Something went out: ${JSON.stringify(sent).slice(0, 300)}`)
  await see(/review #15381|Review/)
})

await scene('The PR page now opens the item, and a second Track is refused', async () => {
  await go(`/?pr=${PR}`)
  await page.getByRole('link', { name: 'Open the item' }).waitFor({ timeout: 20_000 })
  const again = await fetch(`${process.env.E2E_URL}/api/track-pr?ref=anchor-g/mono%23${PR}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ kind: 'bug' }) })
  if (again.ok) throw new Error('A tracked PR was tracked twice')
})

await finish()
