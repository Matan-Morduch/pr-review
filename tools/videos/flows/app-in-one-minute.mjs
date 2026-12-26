import fs from 'node:fs'
import path from 'node:path'
const read = (file) => JSON.parse(fs.readFileSync(file, 'utf8'))
const option = (key, label) => ({ key, label, detail: '' })
/** One feature that waits for your answers, one with a plan to read, and a stack in review. */
const world = (dir) => {
  const review = path.join(dir, 'data/anchor-g__mono__14737.review.json'), saved = read(review)
  saved.cycles = saved.cycles.slice(0, 1).map((cycle) => ({ ...cycle, sections: cycle.sections.map((section) => ({ ...section, kind: 'code' })), comments: [], replies: [], sentAt: null, finishedAt: null, summary: null }))
  fs.writeFileSync(review, JSON.stringify({ ...saved, nextCommentId: 1 }))
  const file = path.join(dir, 'data/work/w-aaaa00009301.json'), work = read(file), worktree = path.join(dir, 'home/dev-vm/wt/resend-all'), docs = path.join(worktree, work.specDir)
  fs.mkdirSync(docs, { recursive: true })
  fs.writeFileSync(path.join(docs, 'spec.md'), '# Resend all overdue invoices\n\n## Who\n\n- Only admins see the button\n- It sends up to 100 invoices at once\n\n## What happens\n\n- Every overdue invoice is sent again to its client\n- An invoice without an email is skipped and listed\n- The activity log says who pressed the button\n')
  fs.writeFileSync(path.join(docs, 'tasks.md'), '- [ ] T001 Find the overdue invoices\n- [ ] T002 Send them in batches of 20\n')
  fs.writeFileSync(file, JSON.stringify({ ...work, worktree, audits: work.audits.slice(0, 2) }))
  fs.writeFileSync(path.join(dir, 'data/work/w-aaaa00009310.json'), JSON.stringify({ ...work, id: 'w-aaaa00009310', ticket: 'ANCR-9310', title: 'Remind clients before the due date', stage: 'clarify', branch: 'remind', audits: [], slices: [], specDir: 'specs/remind',
    understand: { summary: 'A client gets a reminder before an invoice is due.', parts: [], edgeCases: [], unclear: [] },
    questions: [{ id: 'q1', question: 'When is the reminder sent?', why: 'The ticket says only "before the due date".', options: [option('1', '3 days before'), option('2', 'The day before')], recommended: '1', evidence: '', board: null }, { id: 'q2', question: 'Who can turn it off?', why: '', options: [option('1', 'Admins only'), option('2', 'Everyone on the account')], recommended: '1', evidence: '', board: null }] }))
  const made = read(path.join(dir, 'world.json'))
  made.tickets.push({ ...made.tickets.find((one) => one.id === 'ANCR-9301'), id: 'ANCR-9310', title: 'Remind clients before the due date', description: 'Send a reminder before an invoice is due.' })
  fs.writeFileSync(path.join(dir, 'world.json'), JSON.stringify(made))
}
// Goes to another page of the app without loading it again, so the film has no empty page.
const open = (page, url) => page.evaluate((to) => { history.pushState(null, '', to); dispatchEvent(new PopStateEvent('popstate')) }, url)
const MAIN = { x: 280, y: 60, width: 620, height: 440 }
export default { prepare: world, start: '/?at=work', steps: [
  { do: async ({ page, to, wait }) => { await wait(1200); await to(page.getByText(/^Needs you · /).first()) } },
  { do: async ({ area, click, page, to, wait, zoom }) => { await click(page.getByRole('button', { name: 'New…' }).first()); const d = page.getByRole('dialog').first(); await d.waitFor(); zoom(1.6, await area(d)); await wait(300); for (const kind of ['Feature', 'Bug', 'Just talk']) { await to(d.getByRole('button', { name: kind, exact: true })); await wait(250) } } },
  { do: async ({ page, to, wait, zoom }) => { zoom(); await page.keyboard.press('Escape'); await wait(500); await open(page, '/?item=feature:ANCR-9310'); const card = page.locator('[data-card="q1"]'); await card.waitFor(); zoom(1.4, { ...MAIN, y: 160 }); await to(card.getByText('3 days before')); await wait(1500); zoom(); await wait(700); await open(page, '/?item=feature:ANCR-9301&review=spec'); const full = page.getByRole('dialog', { name: 'Plan review in full screen' }); await full.getByText('Only admins see the button').waitFor(); await wait(1500); await to(full.getByRole('button', { name: 'Approve and build' })); await wait(1300) } },
  { do: async ({ page, place, to, wait, zoom }) => { await open(page, '/?item=feature:ANCR-5737'); const stack = page.getByRole('region', { name: 'Stack' }); zoom(); await stack.waitFor(); await wait(700); await place(stack, 70); zoom(1.25, { x: 270, y: 40, width: 1010, height: 460 }); await to(stack.locator('[data-row$="#14737"]').getByText(/^Part 3/).first()); await wait(900); await to(page.locator('.sf-chat').getByText(/dev-vm/).first()); await wait(1000) } },
  { do: async ({ click, page, place, to, wait, zoom, type }) => { zoom(); await wait(700); await open(page, '/?pr=14737'); const step = page.locator('.section-row').nth(1); await step.waitFor(); await to(step); await wait(1100); await click(page.locator('.section-row', { hasText: 'returnInvoice' }).first()); await wait(500); const line = page.getByText('ledger.Reverse(ctx').last(); await line.waitFor(); await place(line, 250); zoom(1.36, { x: 330, y: 240, width: 940, height: 160 }); await to(line); await line.hover(); await page.keyboard.press('c'); await page.locator('textarea').last().waitFor(); await type('Wrap this error with the invoice id.'); await wait(900) } },
  { do: async ({ click, page, to, wait, zoom }) => { await page.evaluate(() => scrollTo({ top: 0, behavior: 'smooth' })); zoom(1.6, { x: 900, y: 40, width: 380, height: 300 }); await page.keyboard.press('Escape'); await click(page.getByRole('button', { name: 'More about this PR' }).first()); await wait(300); await to(page.getByRole('button', { name: /^Approve and merge/ }).last()); await wait(900); await page.keyboard.press('Escape'); zoom(); await wait(600); await open(page, '/?pr=14734'); const bar = page.getByRole('region', { name: 'State of this PR' }); await bar.getByText('Merged').first().waitFor(); zoom(1.6, { x: 0, y: 40, width: 800, height: 260 }); await to(bar.getByText('Merged').first()); await wait(1200); await to(bar.getByText(/on demo/).first()) } },
  { do: async ({ page, to, wait, zoom }) => { await wait(500); zoom(); await wait(700); await open(page, '/?at=work'); await page.getByText(/^Needs you · /).first().waitFor(); await to(page.getByRole('link', { name: /^Work/ }).first()); await wait(1300); zoom(1.3, { x: 272, y: 150, width: 984, height: 440 }); await to(page.locator('.sf-board-head').first()); await wait(700); await to(page.locator('[data-row]:not([data-row^="project:"])', { hasText: '#14737' }).getByText('Continue').first()); await wait(500) } },
  { do: async ({ page, to, wait, zoom }) => { zoom(1.6, { x: 272, y: 60, width: 700, height: 200 }); await to(page.getByText(/^Needs you · /).first()); await wait(2400) } },
] }
