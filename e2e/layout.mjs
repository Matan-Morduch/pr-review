// Fails when text is squeezed, or content runs off the right edge.
// Usage: E2E_URL=http://127.0.0.1:5298 node e2e/layout.mjs
import { BASE, open, SHOTS } from './browser.mjs'

let failed = 0
const check = (name, good, found) => {
  if (!good) failed += 1
  console.log(`${good ? 'ok  ' : 'FAIL'} ${name} ${good ? '' : found}`)
}
for (const [width, height] of [[1440, 900], [1280, 800]]) {
  const { page, shot, close } = await open({ width, height, readOnly: true })
  const name = String(width)
  await page.goto(`${BASE}/?pr=14737&tab=files&view=review&step=3`)
  await page.locator('.section-head').waitFor()
  if (await page.locator('.section-compact').count()) await page.locator('.section-toggle').last().click()
  const what = await page.locator('.section-what').evaluate((element) => Math.round(element.getBoundingClientRect().width))
  check(`review step text, ${name}`, what > 300, `${what}px wide`)
  await shot(`layout-step-${width}`)
  await page.goto(`${BASE}/?pr=14737&tab=claude`)
  await page.getByRole('button', { name: 'History', exact: true }).click()
  for (const [label, content] of [['Rounds', '.cycle'], ['How it was prepared', '.history-table']]) {
    await page.locator('button', { hasText: label }).first().click()
    await page.locator(content).first().waitFor()
    const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
    check(`${label.toLowerCase()}, ${name}`, over <= 0, `${over}px past the right edge`)
    await shot(`layout-${label.split(' ')[0].toLowerCase()}-${width}`)
  }
  await close()
}
console.log(`Screenshots in ${SHOTS}`)
process.exit(failed > 0 ? 1 : 0)
