// The ⋯ menu of an item: few entries at once, the rest behind More in the same menu, by mouse, by keyboard and on a phone.
//   npx vite build && node e2e/factory/run.mjs --kept item-menu
import { startFlow } from '../factory/scene.mjs'
import { openItemMenu } from '../itemMenu.mjs'

const { page, scene, go, api, finish } = await startFlow('item-menu', { width: 1280, height: 800 })
const PROJECT = '/?item=feature:ANCR-5737'
const lines = async (list) => (await list.locator(':scope > :is(button, a)').allInnerTexts()).map((text) => text.trim().replace(/ \(\d+\)$/, ''))
const same = (found, wanted) => {
  if (JSON.stringify(found) !== JSON.stringify(wanted)) throw new Error(`The menu has ${found.join(', ')}`)
}
const TOP = ['Run…', 'Decisions', 'Docs…', 'History', 'Rename…', 'Unpin', 'Close…', 'More']
const REST = ['Wait for an answer…', 'Test the whole feature on demo: On…', 'Hold…', 'Start a new conversation', 'Conversations', 'Copy for Linear', 'Open in production…', 'Archive']
const onScreen = async (list) => {
  const box = await list.boundingBox()
  const { width } = page.viewportSize()
  if (!box || box.x < 0 || box.x + box.width > width) throw new Error(`the menu is at ${Math.round(box?.x ?? -1)}, ${Math.round(box?.width ?? 0)} wide`)
  if (await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)) throw new Error('the page scrolls sideways')
}

await scene('A project shows seven entries and More, which opens the rest in the same menu', async () => {
  await go(PROJECT)
  const { list, more } = await openItemMenu(page)
  same(await lines(list), TOP)
  await more.click()
  same(await lines(list), [...TOP, ...REST])
  if ((await page.locator('.sf-menu-list').count()) !== 1) throw new Error('a second menu opened')
  await onScreen(list)
})
await scene('More closes again, and the menu opens closed the next time', async () => {
  const list = page.locator('.sf-menu-list')
  await list.getByRole('button', { name: 'More', exact: true }).click()
  same(await lines(list), TOP)
  await list.getByRole('button', { name: 'More', exact: true }).click()
  await page.keyboard.press('Escape')
  await list.waitFor({ state: 'hidden' })
  same(await lines((await openItemMenu(page)).list), TOP)
  await page.keyboard.press('Escape')
})
await scene('By keyboard: Enter opens More, Tab goes to the first entry behind it, Enter picks it', async () => {
  await page.getByRole('button', { name: 'More for this item' }).focus()
  await page.keyboard.press('Enter')
  for (let at = 0; at < TOP.length; at += 1) await page.keyboard.press('Tab')
  await page.keyboard.press('Enter')
  await page.keyboard.press('Tab')
  await page.keyboard.press('Enter')
  await page.getByRole('dialog').getByLabel('What you wait for').waitFor()
  await page.keyboard.press('Escape')
})
await scene('On a phone every line is 44 px high and the open menu stays on the screen', async () => {
  await page.setViewportSize({ width: 390, height: 844 })
  await go(PROJECT)
  const { list, more } = await openItemMenu(page)
  await more.click()
  await onScreen(list)
  const low = await list.locator(':scope > :is(button, a)').evaluateAll((all) => all.filter((line) => line.getBoundingClientRect().height < 44).map((line) => line.textContent))
  if (low.length > 0) throw new Error(`lower than 44 px: ${low.join(', ')}`)
})
await scene('On a phone a page shorter than the menu does not cut it off', async () => {
  await go('/?item=bug:ANCR-9112')
  const { list, more } = await openItemMenu(page)
  await more.click()
  await onScreen(list)
  const last = await list.getByRole('button', { name: 'Archive', exact: true }).boundingBox()
  const top = await page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.textContent, [last.x + 20, last.y + 20])
  if (top !== 'Archive') throw new Error(`Over Archive lies: ${top?.slice(0, 60)}`)
})
await scene('A bug without a ticket has few entries and shows them all, without More', async () => {
  const { items } = await api('/items')
  await go(`/?item=${encodeURIComponent(items.find((item) => item.id.startsWith('bug:dt:')).id)}`)
  const { list, more } = await openItemMenu(page)
  const found = await lines(list)
  if (found.length > 8 || (await more.count()) !== 0) throw new Error(`The menu has ${found.join(', ')}`)
})

await finish()
