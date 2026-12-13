// Fails when text is squeezed, content runs off the right edge, or the bell covers the drawer.
// Usage: E2E_URL=http://127.0.0.1:5298 node e2e/layout.mjs
import { BASE, open, SHOTS } from './browser.mjs'

let failed = 0
const check = (name, good, found) => {
  if (!good) failed += 1
  console.log(`${good ? 'ok  ' : 'FAIL'} ${name} ${good ? '' : found}`)
}
for (const [width, height] of [[1440, 900], [1280, 800]]) {
  for (const drawer of [false, true]) {
    const { page, shot, close } = await open({ width, height, readOnly: true })
    await page.addInitScript((shown) => localStorage.setItem('pr-review.drawer', JSON.stringify({ open: shown, closed: [] })), drawer)
    const name = `${width}${drawer ? ' with the drawer' : ''}`
    await page.goto(`${BASE}/?pr=14737&tab=files&view=review&step=3`)
    await page.locator('.section-head').waitFor()
    if (await page.locator('.section-compact').count()) await page.locator('.section-toggle').last().click()
    const what = await page.locator('.section-what').evaluate((element) => Math.round(element.getBoundingClientRect().width))
    check(`review step text, ${name}`, what > 300, `${what}px wide`)
    await shot(`layout-step-${width}${drawer ? '-drawer' : ''}`)
    await page.goto(`${BASE}/?pr=14737&tab=claude`)
    for (const [label, content] of [['Review cycles', '.cycle'], ['Ordering history', '.history-table']]) {
      await page.locator('button', { hasText: label }).first().click()
      await page.locator(content).first().waitFor()
      const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
      check(`${label.toLowerCase()}, ${name}`, over <= 0, `${over}px past the right edge`)
      await shot(`layout-${label.split(' ')[0].toLowerCase()}-${width}${drawer ? '-drawer' : ''}`)
    }
    if (drawer) {
      const [bell, side] = await Promise.all(['.notice-bell', '.drawer'].map((selector) => page.locator(selector).boundingBox()))
      check(`bell beside the drawer, ${name}`, Boolean(bell && side && bell.x >= side.x + side.width), JSON.stringify({ bell, side }))
    }
    await close()
  }
}
console.log(`Screenshots in ${SHOTS}`)
process.exit(failed > 0 ? 1 : 0)
