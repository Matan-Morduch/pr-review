// What a new look must not take away: buttons in sight in a small window, the text sizes of Settings › Display and keys, and the box you write in.
import { startFlow } from '../factory/scene.mjs'

const { page, scene, see, go, finish } = await startFlow('kept-looks')
const PR = `/?pr=${encodeURIComponent('anchor-g/mono#14737')}`

for (const [width, address] of [[1280, '/?at=inbox'], [1600, '/?item=feature:ANCR-5737']])
  await scene(`The top bar at ${width} px: one row, the name on the left, Open anything on the right`, async () => {
    await page.setViewportSize({ width, height: 900 })
    await go(address)
    await page.locator('.sf-app > .sf-bar .sf-open').waitFor()
    const bar = await page.evaluate(() => {
      const box = (one) => one.getBoundingClientRect()
      const row = document.querySelector('.sf-app > .sf-bar')
      return { display: getComputedStyle(row).display, row: box(row), name: box(row.querySelector('b')), open: box(row.querySelector('.sf-open')) }
    })
    if (bar.display !== 'flex') throw new Error(`The top bar is ${bar.display}, not flex: another stylesheet took its class`)
    if (bar.row.right - bar.open.right > 24) throw new Error(`Open anything ends ${Math.round(bar.row.right - bar.open.right)} px before the right edge`)
    if (bar.open.left - bar.name.right < 100) throw new Error('Open anything sits right next to the name')
    if (Math.abs(bar.open.top + bar.open.height / 2 - (bar.row.top + bar.row.height / 2)) > 2) throw new Error('Open anything is not centred in the bar')
  })

for (const width of [761, 820, 900, 1000, 1100])
  await scene(`The Inbox in a window of ${width} px: every button is in it and no name is squeezed`, async () => {
    await page.setViewportSize({ width, height: 900 })
    await go('/?at=inbox')
    await see('New for you')
    const wrong = await page.evaluate(() => {
      const box = (one) => one.getBoundingClientRect()
      const out = [...document.querySelectorAll('.sf-inbox :is(button, a)')].filter((one) => box(one).width > 0 && box(one).right > innerWidth).map((one) => `${one.textContent} ends at ${Math.round(box(one).right)}`)
      const thin = [...document.querySelectorAll('.sf-inbox .sf-row-title')].filter((one) => box(one).width < 100 && box(one).height > 50).map((one) => `${one.textContent} is ${Math.round(box(one).width)} wide`)
      const row = [...document.querySelectorAll('.sf-inbox .sf-row')].flatMap((one) => {
        const [text, ...buttons] = [one.querySelector('.sf-row-title'), ...one.querySelectorAll('.sf-inbox-extra .sf-btn')]
        return buttons.filter((button) => box(button).left < box(text).right - 1 && box(button).top < box(text).bottom && box(button).bottom > box(text).top).map((button) => `${button.textContent} covers ${text.textContent}`)
      })
      return [...out, ...thin, ...row]
    })
    if (wrong.length > 0) throw new Error(wrong.join('; '))
  })
await scene('The setup of a project in a small window: every button is in it, beside its row', async () => {
  for (const width of [780, 820, 900]) {
    await page.setViewportSize({ width, height: 900 })
    await go('/?item=feature:ANCR-5737')
    const rows = page.getByRole('region', { name: 'Project setup' })
    await rows.getByRole('button', { name: /^Archive/ }).waitFor()
    const wrong = await rows.locator('.sf-row button').evaluateAll((all) => all.filter((one) => one.getBoundingClientRect().right > innerWidth).map((one) => one.textContent))
    const names = await rows.locator('.sf-row-title').evaluateAll((all) => all.filter((one) => one.scrollWidth > one.clientWidth + 1 && getComputedStyle(one).display !== 'inline').map((one) => one.textContent))
    if (wrong.length + names.length > 0) throw new Error(`${width} px: off the edge: ${wrong.join(', ')}; squeezed: ${names.join(', ')}`)
  }
})
await page.setViewportSize({ width: 1440, height: 900 })
const grows = async (id, selector) => {
  const size = () => page.locator(selector).first().evaluate((one) => Number.parseFloat(getComputedStyle(one).fontSize))
  const before = await size()
  await page.evaluate((name) => document.documentElement.style.setProperty(name, '1.5'), `--fs-${id}`)
  const after = await size()
  await page.evaluate((name) => document.documentElement.style.setProperty(name, '1'), `--fs-${id}`)
  if (Math.abs(after / before - 1.5) > 0.01) throw new Error(`${selector} goes from ${before} to ${after} px when "${id}" is 150 %`)
}
await scene('Text sizes: "Comments and answers" also makes the replies of Claude bigger', async () => {
  await go(PR)
  await page.locator('.claude-replies .markdown-body p').first().waitFor()
  await grows('comments', '.claude-replies .markdown-body p')
})
await scene('Text sizes: "Conversations" also makes the chat of a pull request bigger', async () => {
  await go(`${PR}&tab=claude`)
  await page.locator('.console-item .markdown-body').first().waitFor()
  await grows('console', '.console-item .markdown-body')
})
for (const [width, height] of [[390, 844], [1440, 900]])
  await scene(`The chat of a pull request keeps its box in sight below a note, at ${width} px`, async () => {
    await page.setViewportSize({ width, height })
    await page.route('**/api/**', (route) => (route.request().method() === 'GET' ? route.continue() : route.abort()))
    await go(`${PR}&tab=claude`)
    const input = page.locator('.console-input')
    await input.getByRole('textbox').fill('Rename it.')
    await input.getByRole('button', { name: /^Send/ }).click()
    await see(/Failed to fetch/)
    const send = input.getByRole('button', { name: /^Send/ })
    await send.waitFor()
    await page.waitForTimeout(500)
    if ((await input.getByRole('button', { name: /^(Ask|Btw)/ }).count()) > 0) throw new Error('A chat where Claude is not working has only Send')
    const seen = await send.evaluate((one) => {
      const { left, top, width: wide, height: high } = one.getBoundingClientRect()
      return one.contains(document.elementFromPoint(left + wide / 2, top + high / 2))
    })
    if (!seen) throw new Error('Send is covered or below the screen')
  })
await finish()
