import { startFlow } from '../factory/scene.mjs'

// What must not get lost, go out twice, or hit the wrong row.
const { page, scene, see, go, goWork, api, finish } = await startFlow('kept-safe')
const ok = (right, what) => {
  if (!right) throw new Error(what)
}
const dialog = page.getByRole('dialog')
const more = async (name) => {
  await page.getByRole('button', { name: 'More for this item' }).click()
  await page.getByRole('button', { name, exact: true }).click()
}
const posts = (pattern) => {
  const seen = []
  const note = (request) => request.method() !== 'GET' && pattern.test(request.url()) && seen.push(request.url())
  page.on('request', note)
  return seen
}
const alert = '/?item=bug%3AANCR-9078'
const feature = '/?item=feature%3AANCR-5737'

await scene('Copying works over plain http, where the browser has no clipboard for a page', async () => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true })
    window.copied = []
    document.addEventListener('copy', () => window.copied.push(String(document.activeElement?.value ?? '')))
  })
  await go(feature)
  await see('Return an ad-hoc invoice')
  await more('Copy for Linear')
  await see('Copied for Linear')
  ok((await page.evaluate(() => window.copied.join())).includes('ANCR-5737'), 'nothing was copied')
})
await scene('⌘Enter pressed twice sends once, and what you type meanwhile stays', async () => {
  await go('/?item=work%3Aw-aaaa00007a5c')
  const box = page.getByRole('textbox', { name: 'Message' })
  await box.fill('Only once please')
  const sent = posts(/work\/step/)
  await page.route('**/api/work/step**', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 900))
    await route.continue()
  })
  await page.keyboard.press('Meta+Enter')
  await page.keyboard.press('Meta+Enter')
  await box.fill('The next thought')
  await page.waitForTimeout(2500)
  await page.unroute('**/api/work/step**')
  ok(sent.length === 1, `it was sent ${sent.length} times`)
  ok((await box.inputValue()) === 'The next thought', 'the text written meanwhile is gone')
  await box.fill('')
})
await scene('A sheet whose server says no stays open with your text, and a reload keeps it', async () => {
  await go(feature)
  await page.route('**/api/item/mark', (route) => route.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"The disk is full"}' }))
  await more('Hold…')
  await dialog.getByRole('textbox').fill('Until the copy is confirmed')
  await dialog.getByRole('button', { name: 'Hold', exact: true }).click()
  await see('The disk is full', dialog)
  await page.unroute('**/api/item/mark')
  await page.reload()
  await see('Return an ad-hoc invoice')
  await more('Hold…')
  ok((await dialog.getByRole('textbox').inputValue()) === 'Until the copy is confirmed', 'the reason is gone')
  await dialog.getByRole('button', { name: 'Cancel' }).click()
})
await scene('A half-written wait and a half-written reply in Close survive a reload', async () => {
  await go(feature)
  await more('Wait for an answer…')
  await dialog.getByPlaceholder('Product confirms the copy').fill('Dana answers about fees')
  await page.reload()
  await see('Return an ad-hoc invoice')
  await more('Wait for an answer…')
  ok((await dialog.getByPlaceholder('Product confirms the copy').inputValue()) === 'Dana answers about fees', 'the wait is gone')
  await go(alert)
  await more('Close…')
  await dialog.getByRole('textbox').fill('Fixed, thanks for the report')
  await page.reload()
  await more('Close…')
  await page.waitForTimeout(500)
  ok((await dialog.getByRole('textbox').inputValue()) === 'Fixed, thanks for the report', 'the reply is gone')
})
await scene('A file that did not arrive goes along on the second try', async () => {
  await go('/?at=work')
  await page.getByRole('button', { name: 'New…' }).first().click()
  await dialog.getByRole('button', { name: 'Just talk', exact: true }).click()
  await dialog.getByRole('textbox').first().fill('An idea with a picture')
  await dialog.getByRole('button', { name: 'Options' }).click()
  await dialog.locator('input[type=file]').setInputFiles({ name: 'sketch.txt', mimeType: 'text/plain', buffer: Buffer.from('a sketch') })
  await page.route('**/api/work/file**', (route) => route.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"The disk is full"}' }))
  await dialog.locator('.sf-btn.primary').click()
  await see('The disk is full', dialog)
  await page.unroute('**/api/work/file**')
  await dialog.locator('.sf-btn.primary').click()
  await page.waitForURL(/item=work/)
  const made = (await api('/work')).items.filter((item) => item.notes.includes('picture') || item.title.includes('picture'))
  ok(made.length === 1, `${made.length} items were made`)
  ok(made[0].files.length === 1, 'the file was left out')
})
await scene('A button whose request fails says so', async () => {
  await goWork()
  await page.route('**/api/inbox/mark', (route) => route.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"The disk is full"}' }))
  const first = (await api('/inbox')).fresh[0]
  await page.unroute('**/api/inbox/mark')
  await api('/inbox/mark', { key: first.key, action: 'snooze', until: new Date(Date.now() + 3_600_000).toISOString(), untilWhat: 'time', signature: first.signature })
  await page.getByRole('button', { name: 'Show later' }).click()
  await page.route('**/api/inbox/mark', (route) => route.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"The disk is full"}' }))
  await dialog.getByRole('button', { name: 'Bring back' }).first().click()
  await see('The disk is full')
  await page.unroute('**/api/inbox/mark')
})
await scene('A click on a row that just moved under the mouse does nothing', async () => {
  await goWork()
  await see(/^Needs you · /)
  await page.waitForTimeout(1000)
  const rows = page.locator('[aria-label="Needs you"] > .sf-board-in')
  const target = await rows.nth(1).getByRole('button', { name: /^More for/ }).boundingBox()
  await page.mouse.move(target.x + target.width / 2, target.y + target.height / 2)
  const above = await rows.first().getAttribute('data-row')
  const top = (await api('/inbox')).blocked.find((row) => row.key === above)
  const moved = page.evaluate(
    ([x, y]) =>
      new Promise((resolve) => {
        const rowAt = () => document.elementFromPoint(x, y)?.closest('[data-row]')?.getAttribute('data-row')
        const before = rowAt()
        const look = () => (rowAt() !== before ? resolve(true) : setTimeout(look, 5))
        look()
      }),
    [target.x + target.width / 2, target.y + target.height / 2],
  )
  await api('/inbox/mark', { key: top.key, action: 'snooze', until: new Date(Date.now() + 3_600_000).toISOString(), untilWhat: 'time', signature: top.signature })
  await moved
  await page.mouse.down()
  await page.mouse.up()
  await see('The list just moved')
  ok((await page.getByText('Why is this here?').count()) === 0, 'the menu of another row opened')
  await page.waitForTimeout(800)
  await page.mouse.down()
  await page.mouse.up()
  await see('Why is this here?')
})
await finish()
