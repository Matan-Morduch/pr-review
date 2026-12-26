import fs from 'node:fs'
import path from 'node:path'
const json = (text, value) => `${text}\n${JSON.stringify(value)}`
const question = (id, text, options, recommended) => ({ id, question: text, why: '', options: options.map((label, at) => ({ key: String(at + 1), label, detail: '' })), recommended, evidence: '', board: null })
const slice = (id, title, dependsOn = []) => ({ id, title, lane: 'go', dependsOn, tasks: 3, summary: '' })
const reads = (...files) => files.map((file) => ({ name: 'Read', input: { file_path: file } }))
const read = (file) => JSON.parse(fs.readFileSync(file, 'utf8'))
const PLAN = {
  'spec.md': '# Resend all overdue invoices\n\n## Who\n\n- Only admins see the button\n- It sends up to 100 invoices at once\n\n## What happens\n\n- Every overdue invoice is sent again to its client\n- An invoice without an email is skipped and listed\n- The activity log says who pressed the button\n',
  'plan.md': '# Plan\n\n- One new endpoint finds the overdue invoices\n- A background job sends them in batches of 20\n',
  'work-split.md': '# Work split\n\n- Part 1 finds the overdue invoices\n- Part 2 sends them, after Part 1\n- Part 3 adds the button, after Part 1\n',
  'tasks.md': '- [ ] T001 Find the overdue invoices\n- [ ] T002 Send them in batches of 20\n- [ ] T003 Show the button to admins\n',
}
/** The ticket has no work yet, and Claude has an answer for each step of a new feature. */
export const newFeature = (dir) => {
  fs.rmSync(path.join(dir, 'data/work/w-aaaa00009301.json'))
  const file = path.join(dir, 'answers.json')
  fs.writeFileSync(file, JSON.stringify([
    { match: 'He asks about one row', delayMs: 700, text: 'More than 100 are sent in the next run, 10 minutes later.' },
    { match: 'Start these slices now: S1 ', delayMs: 1500, text: json(`Part 1 is building on dev-vm.\n[session] ${JSON.stringify({ machine: 'dev-vm', name: 'ancr-9301-s1', branch: 'resend-s1', base: 'master', prompt: 'Build S1' })}`, { started: ['S1'] }) },
    { match: 'Step: (read|understand)', stepMs: 450, tools: reads('services/billing/overdue.go', 'services/email/invoice.go', 'web/invoices/list.tsx'), delayMs: 300, text: json('I read the ticket and the code. I will write a spec next.', { understand: { summary: 'A vendor can resend every overdue invoice at once.', parts: [], edgeCases: [], unclear: [] } }) },
    { match: "Matan's own answer, word for word", text: json('Your answers are in the spec.', { questions: [] }) },
    { match: 'failing audit raises', text: json('The plan is written and checked.', { audits: [{ name: 'cross-spec audit', status: 'pass', note: '' }], decisions: [] }) },
    { match: '"dependsOn": \\[\\]', text: json('The plan is ready: 3 parts.', { audits: [{ name: 'tasks-completeness audit', status: 'pass', note: '' }], slices: [slice('S1', 'Find the overdue invoices'), slice('S2', 'Send them in batches', ['S1']), slice('S3', 'The Resend all button', ['S1'])] }) },
    { match: '"specDir"', text: json('The spec is written. 3 points are open.', { specDir: 'specs/9301', questions: [question('q1', 'Who can resend all overdue invoices?', ['Admins only', 'Everyone on the account'], '1'), question('q2', 'How many invoices at once?', ['Up to 100', 'No limit'], '1'), question('q3', 'Send a copy to the vendor?', ['Yes, one summary email', 'No copy'], '2')] }) },
    ...read(file),
  ]))
}
/** What Claude wrote for the plan, in the checkout of the feature. */
export const writePlan = (dir) => {
  const folder = path.join(dir, 'data/work')
  const work = fs.readdirSync(folder).filter((name) => name.endsWith('.json')).map((name) => read(path.join(folder, name))).find((one) => one.ticket === 'ANCR-9301')
  for (const [name, text] of Object.entries(PLAN)) { const file = path.join(work.worktree, work.specDir, name); fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text) }
}
const LEFT = { x: 0, y: 40, width: 900, height: 400 }
const dialog = (p) => p.getByRole('dialog').first()
const card = (p, id) => p.locator(`[data-card="${id}"]`)
const full = (p) => p.getByRole('dialog', { name: 'Plan review in full screen' })
const good = (p) => full(p).locator('.plan-part-head').getByRole('button', { name: 'Looks good' })
export default { prepare: newFeature, start: '/?at=work', steps: [
  { do: async ({ area, click, page, wait, zoom }) => { await click(page.getByRole('button', { name: 'New…' }).first()); await dialog(page).waitFor(); await wait(300); zoom(1.6, await area(dialog(page))); await wait(700); await page.keyboard.insertText('https://linear.app/sandbox/issue/ANCR-9301') } },
  { do: async ({ page, to, wait }) => { await to(page.getByText(/This looks like/).first()); await wait(1400); await to(dialog(page).getByRole('button', { name: 'Task', exact: true })) } },
  { do: async ({ click, page, to, wait, zoom }) => { await click(dialog(page).getByRole('button', { name: 'Start', exact: true })); await page.waitForURL(/item=/); zoom(1.4, LEFT); await to(page.getByText(/Next by itself/).first()); await card(page, 'q1').waitFor({ timeout: 30000 }) } },
  { do: async ({ area, click, page, place, wait, to, zoom }) => { await place(card(page, 'q1'), 90); zoom(1.35, await area(card(page, 'q1'))); await wait(700); await click(card(page, 'q1').getByRole('radio', { name: /Admins only/ })); await wait(500); await click(card(page, 'q2').getByRole('radio', { name: /My own answer/ })); await page.keyboard.insertText('Up to 100, oldest first') ; await wait(500); await click(card(page, 'q2').getByRole('button', { name: 'Use this answer' })) } },
  { do: async ({ area, click, page, place, wait, zoom }) => { const c = card(page, 'q3'); await page.context().grantPermissions(['clipboard-read', 'clipboard-write']); await place(c, 200); zoom(1.35, await area(c)); await wait(900); zoom(); await click(c.getByRole('button', { name: 'Copy for Linear' })); await wait(1700); zoom(1.35, await area(c)); await wait(400); await click(c.getByRole('radio', { name: /No copy/ })); } },
  { do: async ({ click, dir, page, to, zoom }) => { await click(page.getByRole('button', { name: /^Write answers/ }).last()); writePlan(dir); await page.evaluate(() => document.querySelector('.sf-next')?.scrollIntoView({ block: 'center', behavior: 'smooth' })); zoom(1.4, LEFT); await to(page.getByText(/Next by itself/).first()); await page.locator('.sf-next').getByRole('button', { name: 'Review the plan' }).waitFor({ timeout: 30000 }) } },
  { do: async ({ area, click, page, wait, zoom, to }) => { await click(page.locator('.sf-next').getByRole('button', { name: 'Review the plan' })); zoom(); const row = full(page).locator('[data-row]', { hasText: 'up to 100 invoices' }).first(); await row.waitFor(); await wait(500); zoom(1.45, await area(row)); await to(row); await row.hover(); await wait(300); await click(row.getByRole('button', { name: 'Write on this row' })); await page.keyboard.insertText('What if there are more than 100?'); await wait(500); await click(full(page).locator('.plan-new').getByRole('button', { name: 'Ask Claude' })); await full(page).getByText('More than 100 are sent').waitFor(); await wait(1200) } },
  { do: async ({ area, click, page, wait, zoom }) => { zoom(); await wait(300); for (const part of ['Design', 'Tasks', 'Work split', null]) { await click(good(page)); if (part) await full(page).locator('.plan-part-head').getByRole('heading', { name: part }).waitFor(); await wait(350) } const ok = full(page).getByRole('button', { name: 'Approve and build' }); zoom(1.4, await area(ok)); await wait(500); await click(ok); zoom() } },
  { do: async ({ page, wait, to, zoom }) => { if (await full(page).count()) await page.keyboard.press('Escape'); await page.evaluate(() => scrollTo({ top: 0 })); await page.getByText(/Next by itself: build/).first().waitFor(); zoom(1.4, { x: 0, y: 100, width: 900, height: 500 }); await to(page.locator('.sf-next').getByRole('button', { name: 'Watch' })); await wait(2200) } },
] }
