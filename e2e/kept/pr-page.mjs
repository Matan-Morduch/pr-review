// The PR page says one thing about where you are, and fits a phone.
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { answers } from '../answers.mjs'
import { startFlow } from '../factory/scene.mjs'

const { page, scene, go, api, finish } = await startFlow('kept-pr-page')
const bar = page.getByRole('region', { name: 'State of this PR' })
const button = (name, where = page) => where.getByRole('button', { name, exact: true }).first()
const is = (found, wanted, what) => {
  if (found !== wanted) throw new Error(`${what}: expected ${wanted}, found ${found}`)
}

await scene('The bar never marks a step viewed that is not on screen', async () => {
  await go('/?pr=13839')
  await button('Prepare the review', bar).click()
  await page.waitForTimeout(1500)
  if (await button('Another conversation').isVisible()) await button('Another conversation').click()
  if (await button('New conversation').isVisible()) await button('New conversation').click()
  // Choosing the session is the only click: the order you asked for goes on by itself.
  await button('Viewed, next step', bar).waitFor({ timeout: 30_000 })
  await button('GitHub').click()
  const before = await page.locator('.pr-read').getAttribute('aria-label')
  await button('Back to the steps', bar).click()
  await page.locator('.section-head').waitFor()
  is(await page.locator('.pr-read').getAttribute('aria-label'), before, 'lines read')
  is(await page.getByRole('button', { name: 'Viewed, next step' }).count(), 1, 'buttons that go on')
  is(await page.locator('.section-count').count(), 0, 'step counts beside the one in the bar')
  await button('Full screen').click()
  is(await page.locator('.section-head').getByRole('button', { name: 'Viewed, next step' }).count(), 1, 'buttons that go on in full screen')
  await button('Leave full screen').click()
})

await scene('A teammate’s PR: Order, Start on a machine, and the steps come without another click', async () => {
  await go('/?pr=14810')
  await bar.getByText('dana-dev’s PR').waitFor()
  await button('Prepare the review', bar).click()
  await page.getByRole('button', { name: /^Start on / }).click({ timeout: 20_000 })
  await button('Viewed, next step', bar).waitFor({ timeout: 40_000 })
  is(await page.getByRole('dialog', { name: 'Where Claude works' }).count(), 0, 'session panels over the bar')
})

answers([{ match: '^From now on you are the Claude session of pull request', text: 'I am the session of this PR now.', delayMs: 3000 }])
const refused = async () => page.getByText('Claude is already working on this PR').count()

await scene('Order, then Fork from the feature lead: the order waits for the fork instead of being refused', async () => {
  await go('/?pr=14739')
  await button('Prepare the review', bar).click()
  await button('Start with what Claude knows of the project').click({ timeout: 20_000 })
  await button('Viewed, next step', bar).waitFor({ timeout: 40_000 })
  is(await refused(), 0, 'refusals shown')
})

await scene('Fork from the feature lead, then Order before the copy is ready: the order waits for the fork', async () => {
  await go('/?pr=14738')
  await page.locator('.pr-chip > button').first().click()
  await button('Start with what Claude knows of the project').click({ timeout: 20_000 })
  await page.locator('.pr-top-text').click()
  await button('Prepare the review', bar).click()
  await button('Viewed, next step', bar).waitFor({ timeout: 40_000 })
  is(await refused(), 0, 'refusals shown')
})

await scene('On a phone nothing is wider than the screen, and the steps can be opened', async () => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.evaluate(() => window.localStorage.removeItem('pr-review.sidebar-collapsed'))
  await page.reload()
  const title = await page.locator('.pr-top-text').boundingBox()
  if (!title || title.width < 340) throw new Error(`The title is ${title?.width} px wide`)
  await button('Show sidebar').click()
  await page.locator('.section-row').first().waitFor()
  is(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), 0, 'px too wide')
  await page.locator('.file-path').first().waitFor()
})

await scene('A session on a machine that is down is not called free', async () => {
  await page.setViewportSize({ width: 1440, height: 900 })
  const down = path.join(process.env.E2E_SANDBOX, 'down')
  const had = existsSync(down)
  mkdirSync(down, { recursive: true })
  writeFileSync(path.join(down, 'homebox'), '')
  await api('/machines/status?fresh=1')
  try {
    await go('/?pr=14140')
    await page.locator('.pr-chip > button', { hasText: 'Claude · homebox · down' }).waitFor({ timeout: 60_000 })
  } finally {
    rmSync(had ? path.join(down, 'homebox') : down, { recursive: true })
  }
})
await scene('The Claude tab is the conversation; History has the rounds and how it was prepared', async () => {
  const history = page.getByRole('group', { name: 'History' })
  const at = (show) => page.waitForURL((url) => url.searchParams.get('show') === show)
  await go('/?pr=14737&tab=claude')
  await page.locator('.console').waitFor()
  if (await history.count()) throw new Error('the conversation shows the other views')
  await button('History').click()
  await page.locator('.cycle').first().waitFor()
  await at('cycles')
  await history.getByRole('button', { name: 'How it was prepared' }).click()
  await page.locator('.history-table').waitFor()
  await at('ordering')
  await page.reload()
  await page.locator('.history-table').waitFor()
  await button('‹ Conversation').click()
  await page.locator('.console').waitFor()
  await at(null)
})
await scene('Old links open their view in History, and the Claude tab leads back to the conversation', async () => {
  for (const [old, content] of [['tab=cycles', '.cycle-comment'], ['tab=claude&show=cycles', '.cycle-comment'], ['tab=claude&show=ordering', '.history-table']]) {
    await go(`/?pr=14737&${old}`)
    await page.locator(content).first().waitFor()
  }
  await button('Claude').click()
  await page.locator('.console').waitFor()
})
await finish()
