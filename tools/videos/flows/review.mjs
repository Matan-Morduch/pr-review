import { freshReview } from '../box.mjs'
const btn = (p, n) => p.getByRole('button', { name: n }).first()
const box = (p) => p.getByPlaceholder('Ask about it, or write what should change').last()
export default { prepare: freshReview, start: '/?pr=14737', steps: [
  {},
  { do: async ({ area, click, page, zoom, wait }) => { const b = btn(page, /Prepare the review/); zoom(1.7, await area(b)); await wait(700); await click(b); await btn(page, 'Viewed, next step').waitFor(); await wait(300); zoom() } },
  { do: async ({ area, to, page, wait, zoom }) => { const a = page.getByText('POST /returns route').first(); zoom(1.9, { ...(await area(a)), x: 0, width: 640, y: 380, height: 40 }); await to(a); await wait(1700); await to(page.getByText('ledger.Reverse', { exact: true }).first()) } },
  { do: async ({ area, to, page }) => { await to(page.getByText(/4 with no logic changed/).last()) } },
  { do: async ({ area, click, page, wait, zoom }) => { zoom(); await wait(1900); await click(btn(page, 'Viewed, next step')); await wait(1500); await click(btn(page, 'Viewed, next step')) } },
  { do: async ({ area, to, page, wait, zoom, place }) => { const l = page.getByText('ledger.Reverse(ctx').last(); await place(l, 250); const b = await area(l); zoom(1.36, { x: 330, y: b.y + 60, width: 940, height: 60 }); await to(l); await l.hover(); await wait(900); await page.keyboard.press('c') } },
  { do: async ({ area, page, wait, type, click }) => { await type('Does this retry on a timeout?'); await wait(700); await click(page.getByRole('button', { name: /^Ask now/ }).first()) } },
  { do: async ({ area, page, to, wait, place, zoom }) => { const a = page.getByText(/It fails fast/).last(); await a.waitFor(); await place(a, 300); const b = await area(a); zoom(1.36, { x: 330, y: b.y - 10, width: 940, height: 40 }); await wait(500); await to(a); await wait(1200) } },
  { do: async ({ area, page, to, wait, type, click, place, zoom }) => { const l = page.getByText('return err', { exact: false }).last(); await place(l, 250); const b = await area(l); zoom(1.36, { x: 330, y: b.y + 60, width: 940, height: 60 }); await to(l); await l.hover(); await wait(400); await page.keyboard.press('c'); await box(page).waitFor(); await type('Wrap this error with the invoice id.'); await wait(700); await click(page.getByRole('button', { name: /^Request a change/ }).and(page.locator(':enabled')).first()); await wait(500) } },
  { do: async ({ area, page, to, wait }) => { await wait(400); await to(page.getByText('Pending').last()) } },
  { do: async ({ area, click, page, wait, zoom }) => { zoom(); await wait(2600); await click(btn(page, /^Send review/)) } },
  { do: async ({ area, page }) => { await btn(page, 'Read replies').waitFor({ timeout: 30000 }) } },
  { do: async ({ area, click, page, wait, zoom }) => { await click(btn(page, 'Read replies')); await wait(900); const a = page.getByText("Claude's summary").last(); zoom(1.35, { x: 0, y: 500, width: 900, height: 60 }); await wait(1800); void a } },
  { do: async ({ area, click, page, wait, zoom }) => { zoom(); await wait(700); await click(btn(page, 'Back to the steps')); await wait(1500) } },
  { do: async ({ area, click, to, page, wait, zoom }) => { await page.evaluate(() => scrollTo({ top: 0, behavior: 'smooth' })); await wait(900); const m = btn(page, 'More about this PR'); zoom(1.6, { x: 900, y: 100, width: 380, height: 260 }); await click(m); await wait(800); await to(page.getByRole('button', { name: /^Approve and merge/ }).last()) } },
] }
