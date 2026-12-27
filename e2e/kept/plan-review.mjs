// The full-screen plan review on real documents: rows, keys, a table row, outdated threads and changed rows, on a phone too.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { answers, json } from '../answers.mjs'
import { startFlow } from '../factory/scene.mjs'

const folder = process.env.E2E_SANDBOX
const worktree = path.join(folder, 'home', 'dev-vm', 'wt', 'resend-all')
const spec = path.join(worktree, 'specs/resend-all/spec.md')
mkdirSync(path.dirname(spec), { recursive: true })
writeFileSync(spec, '# Resend all\n\n## Who\n\n- Admins only\n- Up to 100 at once\n\n| Case | Then |\n|---|---|\n| Nothing overdue | The button is off |\n| No email | Skipped |\n')
writeFileSync(path.join(path.dirname(spec), 'tasks.md'), '- [ ] T001 Find the overdue invoices\n- [ ] T002 Send them in batches of 20\n')
const file = path.join(folder, 'data', 'work', 'w-aaaa00009301.json')
writeFileSync(file, JSON.stringify({ ...JSON.parse(readFileSync(file, 'utf8')), worktree, audits: [] }))
answers([
  { match: 'and asks about one row', text: 'The ticket says admins manage billing.' },
  { match: 'reviews the plan before the build and leaves', delayMs: 2500, text: json('spec.md is changed.', {}) },
])

const { page, scene, see, go, finish } = await startFlow('kept-plan-review')
const full = page.getByRole('dialog', { name: 'Plan review in full screen' })
const row = (text) => full.locator('[data-row]', { hasText: text }).first()

await scene('The card opens the review in full screen on the part you pick, and the address keeps it', async () => {
  await go('/?item=feature:ANCR-9301')
  await page.getByRole('list', { name: 'Parts of the plan' }).getByRole('button', { name: /^Tasks/ }).click()
  await full.getByText('T002 Send them in batches of 20').waitFor()
  await page.reload()
  await full.getByText('T002 Send them in batches of 20').waitFor()
})
await scene('Keys move between parts and rows, and c writes on the focused row', async () => {
  await page.keyboard.press('BracketLeft')
  await page.keyboard.press('BracketLeft')
  await full.getByText('Up to 100 at once').waitFor()
  // The first row takes the focus before the next key, also on a slow machine.
  for (let at = 0; at < 3; at++) {
    await page.keyboard.press('KeyJ')
    await full.locator('.focused').first().waitFor()
  }
  await row('Admins only').and(full.locator('.focused')).waitFor({ timeout: 5000 }).catch(() => {
    throw new Error('j did not focus the third row')
  })
  await page.waitForURL(/row=spec-/, { timeout: 5000 }).catch(() => {
    throw new Error('the focused row is not in the address')
  })
  await page.keyboard.press('KeyC')
  await full.locator('.plan-new textarea').fill('Owners too')
  await full.locator('.plan-new').getByRole('button', { name: 'Add review comment' }).click()
  await see('review comment, not sent yet', full)
})
await scene('A table row takes a question of its own', async () => {
  const cell = full.locator('tr[data-row]', { hasText: 'No email' })
  await cell.click()
  await cell.getByRole('button', { name: 'Write on this row' }).click()
  await full.locator('.plan-new textarea').fill('Is the skipped list shown?')
  await full.locator('.plan-new').getByRole('button', { name: 'Ask Claude' }).click()
  await see('The ticket says admins manage billing.', full)
})
await scene('Looks good asks first while a comment is open', async () => {
  await full.locator('.plan-part-head').getByRole('button', { name: 'Looks good' }).click()
  await see('1 open thread here, 1 not sent yet. Mark it anyway? It stays open.', full)
  await full.getByRole('button', { name: 'Cancel' }).click()
})
await scene('Once sent and changed by the lead, the thread is outdated with its quote, and the changed row lights up', async () => {
  await full.locator('.plan-full-bar').getByRole('button', { name: 'Send review (1)' }).click()
  await see(/Sent · /, full)
  writeFileSync(spec, readFileSync(spec, 'utf8').replace('- Admins only', '- Admins and owners only'))
  await full.getByText('The row changed. It said:').waitFor({ timeout: 30_000 })
  await see('Claude answered', full)
  await row('Admins and owners only').and(full.locator('.changed')).waitFor()
  await see('1 row changed since you looked', full)
})
await scene('Esc goes back to the page', async () => {
  await page.locator('body').click({ position: { x: 5, y: 5 } })
  await page.keyboard.press('Escape')
  await full.waitFor({ state: 'hidden' })
  if (/review=/.test(page.url())) throw new Error('the address still names the review')
})
await scene('On a phone the parts are a strip and the approval stays at the bottom', async () => {
  await page.setViewportSize({ width: 390, height: 844 })
  await go('/?item=feature:ANCR-9301&review=spec')
  await full.locator('.plan-full-bar').getByRole('button', { name: 'Approve and build' }).waitFor()
  await full.getByRole('navigation', { name: 'Parts of the plan' }).getByRole('button', { name: /^Work split/ }).waitFor()
})
await finish()
