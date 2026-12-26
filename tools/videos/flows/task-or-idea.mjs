import { answers, btn, json, quiet, under } from './bug.mjs'
const plan = ['Find every use of the date helper in billing', 'Remove the functions nobody calls', 'Run the billing tests', 'Open a draft pull request'].map((title) => ({ title, detail: '', asksFirst: false }))
const report = { status: 'done', summary: 'Removed 3 unused functions. The billing tests pass.', waitingFor: '', tested: 'the billing tests', logs: '', prUrl: 'https://github.com/anchor-g/mono/pull/14700', ticket: null }
const idea = { title: 'Weekly digest of merged fixes', problem: 'Product does not see which bugs were fixed each week.', keep: ['The merge log'], change: ['One Slack message every Friday, one line for each fix'], open: ['Which fixes count?'] }
const question = { id: 'i1', question: 'Which fixes count?', why: '', options: [{ key: '1', label: 'Only bugs with a ticket', detail: '' }, { key: '2', label: 'Every merged fix', detail: '' }], recommended: '1', evidence: '', board: null }
const ticket = { title: 'Weekly digest of merged fixes', description: 'Every Friday, post one Slack message with the bugs that were fixed this week: one line for each fix, with a link to its ticket.' }
const start = async ({ page, click, type, wait, zoom, area }, text, kind) => { zoom(); await click(btn(page, 'New…')); const sheet = page.getByRole('dialog'); await sheet.waitFor(); await wait(300); zoom(1.5, await area(sheet)); if (kind) { await click(sheet.getByRole('button', { name: kind, exact: true })); await wait(500) } await click(sheet.getByRole('textbox', { name: 'What should Claude work on?' })); await type(text); await wait(500); return sheet }
const ITEM = { x: 173, y: 60, width: 640, height: 390 }
export default { start: '/?at=work', prepare: (dir) => {
  quiet(dir)
  answers(dir, [
    { match: 'Step: do the task', delayMs: 300, text: json('[step:s1] 41 uses\n[step:s2] 3 functions removed\n[step:s3] all pass\n[step:s4] opened', report) },
    { match: 'asksFirst', delayMs: 200, text: json('Planned.', { plan, found: {}, questions: [] }) },
    { match: 'Step: draft the Linear ticket', delayMs: 600, text: json('The draft is ready.', { ticket }) },
    { match: 'every open point into a decision card', delayMs: 500, text: json('One point is open.', { idea, questions: [question] }) },
    { match: 'Option 1: Only bugs', delayMs: 500, text: json('Your answer is in the notes.', { questions: [] }) },
    { match: 'Here is my idea', delayMs: 900, text: json('Good idea. I would send it to Slack every Friday, with one line for each fix. Which fixes should count?', { idea }) },
  ])
}, steps: [
  { do: async (at) => { await at.wait(1700); await start(at, 'Clean up the date helper in billing') } },
  { do: async ({ page, click, to, wait, zoom, place }) => { await click(page.getByRole('dialog').getByRole('button', { name: 'Start', exact: true })); zoom(1.5, ITEM); const list = page.getByRole('list', { name: 'Plan' }); await list.locator('li').first().waitFor(); await place(list, 240); await to(under(list.locator('li').nth(1))); await wait(1500) } },
  { do: async ({ page, click, to, wait, place }) => { const next = page.locator('.sf-next'); await place(next, 200); await click(btn(page, 'Approve and start')); const done = next.getByRole('link', { name: 'Review #14700' }); await done.waitFor({ timeout: 30000 }); await to(under(done)); await wait(1200) } },
  { do: async (at) => { const { page, wait, click, to, zoom } = at; await click(page.getByLabel('Places').getByRole('link', { name: /^Work/ })); const sheet = await start(at, 'A short message every week with what we merged', 'Just talk'); await wait(700); await click(sheet.getByRole('button', { name: 'Start', exact: true })); zoom(1.5, ITEM); const said = page.getByLabel('Conversation').getByText(/Good idea/).first(); await said.waitFor(); await btn(page, 'List the questions to settle').waitFor(); await wait(300); zoom(1.4, { x: 420, y: 60, width: 860, height: 390 }); await to(under(said)); await wait(1800) } },
  { do: async ({ page, click, wait, zoom, place }) => { zoom(1.5, ITEM); await click(btn(page, 'List the questions to settle')); const pick = page.getByRole('radio', { name: /Only bugs with a ticket/ }); await pick.waitFor(); zoom(1.5, { ...ITEM, y: 220 }); await place(pick, 330); await wait(900); await click(pick); await wait(900); zoom(1.5, ITEM); await place(page.locator('.sf-next'), 200); await click(btn(page, 'Write answers (1)')) } },
  { do: async ({ page, click, to, wait, zoom, area }) => { zoom(1.5, ITEM); await click(btn(page, 'Draft ticket')); await click(btn(page, 'Open the draft')); const sheet = page.getByRole('dialog'); await sheet.waitFor(); await wait(200); zoom(1.35, await area(sheet)); await to(under(sheet.getByLabel('Description'))); await wait(1500) } },
] }
