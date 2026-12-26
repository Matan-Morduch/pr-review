// The item page and its sheets at phone width: nothing is cut off sideways, and everything that blocks can be pressed.
//   npx vite build && E2E_PORT=5409 node e2e/factory/run.mjs --kept item-phone
import { startFlow } from '../factory/scene.mjs'

const WIDTH = 390
const { page, scene, see, go, finish } = await startFlow('item-phone', { width: WIDTH, height: 844 })
const dialog = page.getByRole('dialog')
const fits = async (where = 'main, [role=dialog]') => {
  const wide = await page.evaluate(
    ([selector, width]) =>
      [...document.querySelectorAll(selector)].flatMap((root) => [...root.querySelectorAll('*')]).filter((element) => {
        const box = element.getBoundingClientRect()
        // What scrolls sideways inside its own box, such as code, may be wider.
        const scrolls = (() => { for (let parent = element.parentElement; parent; parent = parent.parentElement) if (['auto', 'scroll'].includes(getComputedStyle(parent).overflowX) && parent.scrollWidth > parent.clientWidth && parent.matches('pre, .sf-code')) return true; return false })()
        return box.width > 0 && box.right > width + 1 && !scrolls
      }).slice(0, 4).map((element) => `${element.tagName}.${element.className} ${Math.round(element.getBoundingClientRect().right)}px "${(element.textContent ?? '').slice(0, 40)}"`),
    [where, WIDTH],
  )
  if (wide.length > 0) throw new Error(`cut off:\n     ${wide.join('\n     ')}`)
}
// Big enough for a thumb, and on top of everything else.
const pressable = async (button) => {
  await button.scrollIntoViewIfNeeded()
  const box = await button.boundingBox()
  if (!box || box.height < 36) throw new Error(`the button is ${Math.round(box?.height ?? 0)}px high`)
  await button.click({ trial: true })
}

for (const [name, id] of [['A feature with 7 PRs', 'feature:ANCR-5737'], ['48 PRs by ticket', 'feature:ANCR-8052'], ['A bug', 'bug:ANCR-9112'], ['An investigated alert', 'bug:ANCR-9078'], ['An idea', 'work:w-aaaa00000d1e']])
  await scene(`${name} fits`, async () => {
    await go(`/?item=${encodeURIComponent(id)}`)
    await page.locator('.sf-next').waitFor()
    await page.waitForTimeout(500)
    await fits('main')
    const action = page.locator('.sf-next .sf-btn')
    if (await action.count()) await pressable(action.last())
    await pressable(page.getByRole('button', { name: 'More for this item' }))
  })
await scene('The ⋯ menu stays on the screen', async () => {
  await go('/?item=bug:ANCR-9078')
  await page.getByRole('button', { name: 'More for this item' }).click()
  const box = await page.locator('.sf-menu-list').boundingBox()
  if (!box || box.x < 0 || box.x + box.width > WIDTH) throw new Error(`the menu is at ${Math.round(box?.x ?? -1)}`)
  await page.locator('.sf-menu-list').getByRole('button', { name: 'Close…' }).click()
})
await scene('The Close sheet fits, and its button can be pressed', async () => {
  await see('Reply in the alert thread', dialog)
  await fits('[role=dialog]')
  await pressable(dialog.getByRole('button', { name: 'Close it' }))
  await pressable(dialog.getByLabel('The reply, posted as you'))
  await dialog.getByRole('button', { name: 'Not yet' }).click()
})
await scene('The hand-over sheet fits', async () => {
  await page.locator('.sf-next').getByRole('button', { name: 'Hand over' }).click()
  await dialog.getByLabel('Who').waitFor()
  await fits('[role=dialog]')
  await pressable(dialog.getByRole('button', { name: /send|assign/i }).last())
  await dialog.getByRole('button', { name: 'Cancel' }).click()
})
await scene('The chat is under the page, and can be typed in', async () => {
  await page.getByRole('button', { name: 'Open the conversation' }).click()
  const box = page.getByLabel('Message')
  await box.scrollIntoViewIfNeeded()
  await box.fill('From my phone')
  await pressable(page.getByRole('button', { name: 'Send', exact: true }))
  await fits('main')
})
await scene('A link to a part of Settings lands on that part, also when the parts above it load later', async () => {
  for (const part of ['machines', 'slack']) {
    await go(`/?at=settings&section=${part}`)
    await page.waitForFunction((id) => {
      const [top, bar] = [document.getElementById(id)?.getBoundingClientRect().top, document.querySelector('.sf-main').getBoundingClientRect().top]
      return top !== undefined && Math.abs(top - bar) < 2
    }, `settings-${part}`, { timeout: 5000 })
  }
  await see('Watch for alerts')
  await page.waitForTimeout(500)
  // Whoever scrolls keeps the place.
  await page.locator('.sf-main').dispatchEvent('wheel')
  await page.locator('.sf-main').evaluate((main) => main.scrollTo(0, 0))
  await page.waitForTimeout(300)
  if ((await page.locator('.sf-main').evaluate((main) => main.scrollTop)) !== 0) throw new Error('the page moved by itself')
})
await finish()
