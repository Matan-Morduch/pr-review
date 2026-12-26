// Flow "A morning on Work".
import { startFlow } from './scene.mjs'

const { page, scene, see, gone, goWork, api, finish } = await startFlow('morning')
const row = (text) => page.locator('[data-row]', { hasText: text }).first()
const count = async () => (await api('/inbox')).count

await page.addInitScript(() => {
  if (!localStorage.getItem('pr-review.inbox-visit')) localStorage.setItem('pr-review.inbox-visit', JSON.stringify({ seenAt: new Date(Date.now() - 10 * 3_600_000).toISOString(), awaySince: null }))
})

await scene('Work has the one count', async () => {
  await goWork()
  await see(/^Needs you · /)
  const same = async () => {
    const blocked = await count()
    const said = [await page.locator('.sf-place-work .sf-count').innerText(), /^\((\d+)\)/.exec(await page.title())?.[1], /^(\d+) blocked/.exec(await page.locator('.sf-title .sf-muted').innerText())?.[1]]
    return said.every((text) => text === String(blocked)) ? null : `sidebar ${said[0]}, tab ${said[1]}, page ${said[2]}, server ${blocked}`
  }
  // The first answer comes before the slow sources are read, so give the counts a moment to settle.
  let wrong = await same()
  for (let tries = 0; wrong && tries < 10; tries += 1) {
    await page.waitForTimeout(1000)
    wrong = await same()
  }
  if (wrong) throw new Error(wrong)
})
await scene('while you were away', async () => {
  await see('While you were away')
  await see(/opened 2 draft fixes.*merged #14734/)
})
await scene('the project that holds back the most is first', async () => {
  const heads = await page.locator('.sf-inbox .sf-board-head').allInnerTexts()
  const parts = heads.map((text) => Number(/blocks (\d+) part/.exec(text)?.[1] ?? 0))
  if (!/ANCR-5737[\s\S]*blocks 5 parts/.test(heads[0]) || parts[1] > parts[0]) throw new Error(`first projects: ${heads.slice(0, 2).join(' | ')}`)
})
await scene('why is this here', async () => {
  await row('#14166').getByRole('button', { name: /^More for/ }).click()
  await page.getByRole('button', { name: 'Why is this here?' }).click()
  await see(/Here because the merge queue stopped/)
})
await scene('Resolve opens the PR on the stopped merge', async () => {
  await row('#14166').getByText('Resolve', { exact: true }).click()
  await page.waitForURL(/pr=.*14166/)
  await see(/Merge stopped/i)
})
await scene('you tell Claude how, and the queue takes over', async () => {
  await page.getByRole('button', { name: 'Tell Claude how' }).click()
  await page.locator('textarea').last().fill("Keep master's fallback and add a test for the missing method.")
  await page.getByRole('button', { name: /^Try again/ }).last().click()
  await page.waitForTimeout(800)
  const { entries } = await api('/merge-queue')
  if (entries.find((entry) => entry.number === 14166)?.state !== 'queued') throw new Error('the queue did not take over again')
})
await scene('the row is gone by itself', async () => {
  await goWork()
  await see(/^Needs you · /)
  await gone(/Merge stopped · #14166/)
})
await scene('snooze a row in New for you', async () => {
  await row('#13839').hover()
  await row('#13839').getByRole('button', { name: 'Snooze', exact: true }).click()
  await see(/Snoozed: 1 hour/)
})
await scene('snoozed rows wait under Later', async () => {
  await see(/\d+ snoozed/)
  await page.getByRole('button', { name: 'Show later' }).click()
  await see('Bring back')
  await page.keyboard.press('Escape')
})
await scene('clear by keys: the next row is selected, and every count follows', async () => {
  await page.keyboard.press('j')
  const first = await page.locator('.sf-row.selected').getAttribute('data-row')
  await page.keyboard.press('j')
  // Read at one moment: the merge that Claude tried again can stop and put a row on top by itself.
  const { above, third } = await page.evaluate(() => {
    const rows = [...document.querySelectorAll('.sf-inbox [data-row]:not([data-row^="project:"])')]
    const place = rows.findIndex((row) => row.matches('.selected'))
    return { above: rows[place - 1]?.getAttribute('data-row'), third: rows[place + 1]?.getAttribute('data-row') }
  })
  if (above !== first) throw new Error('the second j does not select the next row')
  const before = await count()
  await page.keyboard.press('e')
  await see(/Cleared until something about it changes/)
  await page.locator(`.sf-row.selected[data-row="${third}"]`).waitFor()
  const after = String(before - 1)
  await page.waitForFunction((want) => document.querySelector('.sf-place-work .sf-count')?.textContent === want && document.title.startsWith(`(${want})`), after)
  await see(new RegExp(`^${after} blocked on you`), page.locator('.sf-title'))
})
await finish()
