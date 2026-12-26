import { readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { answers, json } from '../answers.mjs'
import { startFlow } from '../factory/scene.mjs'

answers([{ match: 'Investigate (the )?bug|ANCR-9112', delayMs: 700, text: json('Found it.', { area: 'backend', sure: true, summary: 'The rounding happens twice.', example: '' }) }])
const { page, scene, see, go, tick, finish } = await startFlow('kept-bug')
const dialog = page.getByRole('dialog')

await scene('A bug that is understood can still be investigated again', async () => {
  await tick('jobs')
  await go('/?item=bug:ANCR-9112')
  await page.getByText('Next: you').first().waitFor({ timeout: 20_000 })
  await page.getByRole('button', { name: 'More for this item' }).click()
  await page.getByRole('button', { name: 'Investigate again' }).click()
  await page.locator('.sf-next').getByText(/Next by itself/).waitFor({ timeout: 10_000 })
})
await scene('Its page names who reported it', async () => {
  await page.locator('.sf-item-head .sf-item-meta[title*="reported by Quinn Tester"]').waitFor()
})
await scene('A pasted screenshot goes along with new work, and with what is there', async () => {
  const paste = (label) =>
    page.getByRole('textbox', { name: label }).first().evaluate((box) => {
      const data = new DataTransfer()
      data.items.add(new File(['x'], 'image.png', { type: 'image/png' }))
      box.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }))
    })
  await go('/?at=work')
  await page.getByRole('button', { name: 'New…' }).click()
  await dialog.getByRole('button', { name: 'Just talk', exact: true }).click()
  await dialog.getByRole('textbox').first().fill('A picture of the idea')
  await paste('What should Claude work on?')
  await dialog.getByRole('button', { name: /^Remove pasted-/ }).waitFor()
  await dialog.getByRole('button', { name: 'Start', exact: true }).click()
  await page.getByRole('button', { name: 'More for this item' }).click({ timeout: 20_000 })
  await page.getByRole('button', { name: 'Docs…' }).click()
  await page.getByRole('link', { name: /^pasted-/ }).waitFor()
  await paste('Notes')
  await page.getByRole('link', { name: /^pasted-/ }).nth(1).waitFor()
})
await scene('Several links go in at once with Enter, and each says what it is and that Claude has not read it', async () => {
  await page.getByLabel('Add a link').fill('https://linear.app/sandbox/issue/ANCR-9078 https://sandbox.slack.com/archives/C2/p1700000000000300')
  await page.getByLabel('Add a link').press('Enter')
  const links = page.locator('#context li')
  await see('Linear', links.filter({ hasText: 'ANCR-9078' }))
  await see('Not read yet', links.filter({ hasText: 'archives/C2' }))
  await page.getByLabel('Add a link').fill('not a link')
  await page.getByLabel('Add a link').press('Enter')
  await see(/"not" is not a web link/)
})
await scene('All rollouts are cleared at once', async () => {
  const file = path.join(process.env.E2E_SANDBOX, 'data', 'automation.json')
  const stored = JSON.parse(readFileSync(file, 'utf8'))
  const [first] = stored.rollouts
  writeFileSync(file, JSON.stringify({ ...stored, rollouts: [first, { ...first, id: 'anchor-g/mono#14735', number: 14735 }] }))
  await go('/?at=activity&view=watching')
  await page.getByRole('button', { name: 'Clear all on demo' }).click()
  await see('No merged fix is on its way to demo')
})
await finish()
