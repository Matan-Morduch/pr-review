// What the app says in a corner never covers a box where somebody types, nor its buttons: wide, in full screen and on a phone.
import { rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { startFlow } from '../factory/scene.mjs'

const root = process.env.E2E_SANDBOX
if (!root) throw new Error('This flow starts #14737 from nothing, so it needs the sandbox folder: E2E_SANDBOX')
rmSync(path.join(root, 'data', 'anchor-g__mono__14737.review.json'), { force: true })
writeFileSync(path.join(root, 'data', 'order-log.json'), JSON.stringify({ entries: [] }))

const { page, scene, go, shot, finish } = await startFlow('toast', { width: 1280, height: 860 })
page.setDefaultTimeout(8000)
const toast = page.locator('.toast, .sf-toast')
const button = (name) => page.getByRole('button', { name }).filter({ visible: true }).first()
const composer = page.locator('.inline-comments .composer').filter({ visible: true }).first()
const settle = () => page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(done, 50)))))

const boxOf = async (where) => {
  const box = await where.boundingBox()
  if (!box) throw new Error('Not on the screen')
  return box
}
const isClearOf = async (where) => {
  await settle()
  const [said, typed] = [await boxOf(toast.first()), await boxOf(where)]
  if (said.x < typed.x + typed.width && said.x + said.width > typed.x && said.y < typed.y + typed.height && said.y + said.height > typed.y) throw new Error(`The toast ${JSON.stringify(said)} covers ${JSON.stringify(typed)}`)
  const { width, height } = page.viewportSize()
  if (said.x < 0 || said.y < 0 || said.x + said.width > width || said.y + said.height > height) throw new Error(`The toast leaves the screen: ${JSON.stringify(said)}`)
  return said
}
const viewNext = async () => {
  await button('Viewed, next step').click()
  await toast.getByText(/^Marked step/).waitFor()
}
const openBox = async () => {
  const line = page.locator('.diff-row.diff-add').filter({ visible: true }).first()
  await line.hover()
  await line.locator('.add-comment').click()
  await composer.locator('textarea').fill('Why is this needed?')
}
const scrollBoxTo = (block) => composer.evaluate((box, where) => box.scrollIntoView({ block: where }), block)

await scene('Wide: at the bottom left, over the list of steps, with Undo', async () => {
  await go('/?pr=14737')
  await button('Prepare the review').click()
  await button('Viewed, next step').waitFor({ timeout: 20_000 })
  await viewNext()
  const [said, side] = [await boxOf(toast), await boxOf(page.locator('.sidebar'))]
  if (said.x < side.x || said.x + said.width > side.x + side.width || said.y + said.height < 800) throw new Error(`Not over the side list: ${JSON.stringify({ said, side })}`)
  await toast.getByRole('button', { name: 'Undo' }).waitFor()
})
await scene('Wide: clear of a comment box at the bottom of the screen', async () => {
  await openBox()
  await scrollBoxTo('end')
  await isClearOf(composer)
})
await scene('Undo in it still works', async () => {
  await composer.getByRole('button', { name: 'Cancel' }).click()
  await viewNext()
  await toast.getByRole('button', { name: 'Undo' }).click()
  await toast.getByText(/^Marked step/).waitFor({ state: 'hidden' })
})
await scene('Full screen: it moves away while you type', async () => {
  await page.getByRole('button', { name: 'Full screen' }).first().click()
  await viewNext()
  await openBox()
  await scrollBoxTo('end')
  await isClearOf(composer)
  await scrollBoxTo('start')
  await isClearOf(composer)
  await composer.getByRole('button', { name: 'Cancel' }).click()
  await page.getByRole('button', { name: 'Leave full screen' }).first().click()
})
await scene('Phone: above the bar at the bottom, and away from the box', async () => {
  await page.setViewportSize({ width: 390, height: 844 })
  await viewNext()
  await isClearOf(page.locator('.pr-state'))
  await shot('toast-phone-quiet')
  await openBox()
  for (const block of ['end', 'center', 'start']) {
    await scrollBoxTo(block)
    await isClearOf(composer)
  }
})
for (const [name, width] of [['Phone', 390], ['Wide', 1280]])
  await scene(`${name}: what an item page says stays off the message box and Send`, async () => {
    await page.setViewportSize({ width, height: 844 })
    await go('/?item=feature:ANCR-5737')
    if (width < 800) await page.getByRole('button', { name: 'Open the conversation' }).click()
    const box = page.locator('form', { has: page.getByRole('textbox', { name: 'Message', exact: true }) })
    await box.getByRole('textbox').fill('Is this one ready?')
    await page.getByRole('button', { name: 'More for this item' }).click()
    await page.getByRole('button', { name: /^Copy/ }).first().click()
    await toast.waitFor()
    for (const block of ['end', 'center']) {
      await box.evaluate((form, where) => form.scrollIntoView({ block: where }), block)
      await box.getByRole('textbox').focus()
      await isClearOf(box)
    }
  })
await finish()
