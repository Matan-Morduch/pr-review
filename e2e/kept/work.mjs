// Work is the old Inbox and the old list of items on one page: every row the server knows is on it once, with the large data set (scripts/sandbox.sh --scale) too.
import assert from 'node:assert/strict'
import { startFlow } from '../factory/scene.mjs'

const { page, scene, go, goWork, api, finish } = await startFlow('work')
const keys = (inbox) => [...inbox.blocked, ...inbox.fresh].map((row) => row.key).sort()
const shown = () => page.locator('.sf-inbox [data-row]').evaluateAll((rows) => rows.map((row) => row.dataset.row))
const onPage = async (inbox) => {
  const known = new Set(keys(inbox))
  return (await shown()).filter((key) => known.has(key)).sort()
}

await scene('an old Inbox link opens Work with the same filter', async () => {
  await go('/?at=inbox')
  await page.waitForURL(/at=work/)
  await page.getByRole('heading', { name: 'Work' }).waitFor()
  await page.locator('.sf-board-head').first().waitFor()
})
await scene('with every project open the page has every row of the Inbox once', async () => {
  await goWork()
  const inbox = await api('/inbox')
  assert.deepEqual(await onPage(inbox), keys(inbox))
  console.log(`     ${inbox.blocked.length} blocked and ${inbox.fresh.length} new`)
})
await scene('the projects stand in the order of what they hold back', async () => {
  const { blocked, holds } = await api('/inbox')
  const order = [...new Set((await shown()).flatMap((key) => blocked.find((row) => row.key === key)?.project ?? []))]
  const held = order.map((project) => holds[project] ?? 0)
  assert.deepEqual(held, [...held].sort((left, right) => right - left))
})
await scene('one project alone shows all of its rows, without a click', async () => {
  const inbox = await api('/inbox')
  const project = inbox.blocked.find((row) => row.project !== null).project
  await go(`/?at=work&in=${project}`)
  await page.locator('.sf-board-head').first().waitFor()
  const own = (rows) => rows.filter((row) => row.project === project)
  assert.deepEqual(await onPage(inbox), keys({ blocked: own(inbox.blocked), fresh: own(inbox.fresh) }))
})
await scene('a project you close stays closed after a reload', async () => {
  await go('/?at=work')
  const head = page.locator('.sf-board-head', { has: page.getByRole('button', { name: /^Hide / }) }).first()
  const key = await head.getAttribute('data-row')
  await head.getByRole('button').click()
  await page.reload()
  await page.locator(`[data-row="${key}"]`).getByRole('button', { name: /^Show / }).waitFor()
})
await scene('Clear takes a row away and Undo brings it back', async () => {
  await goWork()
  const [row] = (await api('/inbox')).fresh
  const line = page.locator(`[data-row="${row.key}"]`)
  await line.getByRole('button', { name: /^More for / }).click()
  await line.getByRole('button', { name: 'Clear', exact: true }).last().click()
  await line.waitFor({ state: 'detached' })
  await page.getByRole('button', { name: 'Undo', exact: true }).click()
  await page.waitForTimeout(1000)
  assert.ok(keys(await api('/inbox')).includes(row.key))
})
await finish()
