// Flow "Start a feature from a ticket": one scene here for each scene of the flow player.
import { addPr, answers, json, machinesFull } from '../answers.mjs'
import { startFlow } from './scene.mjs'

const option = (key, label) => ({ key, label, detail: '' })
const question = (id, text, options, recommended) => ({ id, question: text, why: '', options: options.map((label, at) => option(String(at + 1), label)), recommended, evidence: '', board: null })
const slice = (id, title, dependsOn = []) => ({ id, title, lane: 'go', dependsOn, tasks: 3, summary: '' })
const SLICES = [slice('S1', 'Waiver model and migration'), slice('S2', 'Waive API', ['S1']), slice('S3', 'Bulk waive job', ['S1']), slice('S4', 'Invoice page waive button', ['S1']), slice('S5', 'Activity-log entry', ['S4'])]
const session = (id, machine, base) => `[session] ${JSON.stringify({ machine, name: `ancr-9301-${id.toLowerCase()}`, branch: `waive-${id.toLowerCase()}`, base, prompt: `Build ${id}` })}`

answers([
  { match: 'and asks about one row', text: 'S3 only needs the waiver table, so it waits for S1 alone.' },
  { match: 'reviews the plan before the build', delayMs: 1500, text: json('tasks.md now batches the bulk waive by 20.', {}) },
  { match: 'Start these slices now: S1 ', text: json(`S1 is building on dev-vm.\n${session('S1', 'dev-vm', 'master')}`, { started: ['S1'] }) },
  { match: 'Start these slices now: S2 ', text: json(['S2 on dev-vm, S3 on anchor-mac, S4 on homebox.', session('S2', 'dev-vm', 'master'), session('S3', 'anchor-mac', 'master'), session('S4', 'homebox', 'master')].join('\n'), { started: ['S2', 'S3', 'S4'] }) },
  { match: 'Start these slices now: S5 ', text: json(`S5 starts now.\n${session('S5', 'homebox', 'master')}`, { started: ['S5'] }) },
  { match: 'Step: (read|understand)', delayMs: 2500, text: json('Reading the ticket. I will write a spec next.', { understand: { summary: 'A vendor can resend every overdue invoice at once.', parts: [], edgeCases: [], unclear: [] } }) },
  { match: "Matan's own answer, word for word", text: json('Wrote the answers into the spec.', { questions: [] }) },
  { match: 'failing audit raises', text: json('The plan is written. The audit found one risk in S3.', { audits: [{ name: 'S3 writes every invoice in one transaction', status: 'needs-you', note: 'A bulk waive of 100 invoices would lock the table for seconds.' }], decisions: [] }) },
  { match: '"dependsOn": \\[\\]', text: json('Plan: 5 slices, stacked.', { audits: [], slices: SLICES }) },
  { match: '"specDir"', text: json('Spec is written. 3 points are open.', { specDir: 'specs/9301', questions: [question('q1', 'Who can waive a late fee?', ['Admins only', 'Any seller on the account'], '1'), question('q2', 'Waive in bulk from the invoice list?', ['Yes, up to 100 at once', 'No, one at a time'], '1'), question('q3', 'Email the client when a fee is waived?', ['Yes, a short notice', 'No email'], '2')] }) },
])

const { page, scene, see, go, goWork, api, tick, finish } = await startFlow('feature')
const next = page.locator('.sf-next')
const dialog = page.getByRole('dialog')
const review = page.getByRole('region', { name: 'Plan review' })
const full = page.getByRole('dialog', { name: 'Plan review in full screen' })
const rail = full.getByRole('navigation', { name: 'Parts of the plan' })
const bar = full.locator('.plan-full-bar')
const sliceRow = (title) => page.locator('[data-row]', { hasText: title }).first()
let item = ''

// A session pushed its slice: the PR is on GitHub, and the app looks for it.
const pushed = async (slices) => {
  for (const [number, id, title] of slices) addPr(number, `${id} ${title} [ANCR-9301]`, { head: `waive-${id.toLowerCase()}`, ...(id === 'S1' ? {} : { base: id === 'S5' ? 'waive-s4' : 'waive-s1' }) })
  await api('/hub?fresh=1')
  await tick('herdr-builds')
}

await scene('Work is one list with filters, and New… starts everything', async () => {
  await go('/?at=work')
  await see('ANCR-5737')
  await page.getByRole('button', { name: 'New…' }).first().click()
})
await scene('New… is one box; your tickets wait under it', async () => {
  for (const kind of ['Feature', 'Bug', 'Task', 'Just talk']) await dialog.getByRole('button', { name: kind, exact: true }).waitFor()
  await see('Tickets for you', dialog)
  await dialog.locator('li', { hasText: 'ANCR-9301' }).getByRole('button', { name: 'Use' }).click()
})
await scene('Start makes one item page for the ticket', async () => {
  const box = dialog.getByRole('textbox', { name: 'What should Claude work on?' })
  await box.press('End')
  await box.pressSequentially('Dana wants it behind a flag')
  await see(/This looks like a feature/, dialog)
  await dialog.getByRole('button', { name: 'Start', exact: true }).click()
  await page.waitForURL(/item=/)
  item = new URL(page.url()).searchParams.get('item')
})
await scene('Understand runs by itself, read-only', async () => {
  await see('Next by itself: understand it', next)
  await next.getByRole('button', { name: 'Watch' }).waitFor()
  await go(`/?at=activity&view=history&history=${encodeURIComponent(item)}`)
  await page.getByLabel('Timeline').getByText(/Read the ticket/).waitFor()
  await go(`/?item=${encodeURIComponent(item)}`)
  const { workId } = (await api(`/item?id=${encodeURIComponent(item)}`)).item
  if ((await api(`/work/item?id=${workId}`)).notes !== 'Dana wants it behind a flag') throw new Error('what you know did not go along')
})
await scene('Every open point becomes a decision card with a recommended answer', async () => {
  await next.getByText('settle 3 questions').waitFor({ timeout: 30_000 })
  await see('the build waits on them', next)
  const card = page.locator('[data-card="q1"]')
  await see('Who can waive a late fee?', card)
  await see('Recommended', card)
  await card.getByRole('radio', { name: /My own answer/ }).waitFor()
})
await scene('The cards wait in the Inbox, blocked on you', async () => {
  await goWork()
  const row = page.locator('[data-row]', { hasText: /Questions from Claude/ })
  await see('Who can waive a late fee? and 2 more', row)
  await see(/blocks the build/, row)
  await row.getByText('Answer', { exact: true }).click()
  await row.getByText('Open it instead').click()
  await see('settle 3 questions', next)
})
await scene('The recommended answer on one card, your own on the next', async () => {
  await page.locator('[data-card="q1"]').getByRole('radio', { name: /Admins only/ }).click()
  await see('1 answered · 2 open', next)
  const card = page.locator('[data-card="q2"]')
  await card.getByRole('radio', { name: /My own answer/ }).click()
  await card.getByLabel('Your own answer').fill('Yes, but only from the Overdue filter')
  await page.reload()
  await page.waitForFunction(() => document.querySelector('[data-card="q2"] textarea')?.value.includes('Overdue'))
  await card.getByRole('button', { name: 'Use this answer' }).click()
  await page.locator('[data-card="q3"]').focus()
  await page.keyboard.press('2')
})
await scene('Write answers sends them all in one go', async () => {
  await see('3 answered · ready to send', next)
  await next.getByRole('button', { name: 'Write answers (3)' }).click()
})
await scene('Claude plans 5 slices and audits them; an open audit blocks Build', async () => {
  await next.getByText('answer 1 open check before building').waitFor({ timeout: 40_000 })
  await see('Plan · 5 parts')
  await page.getByText('3 answered', { exact: true }).click()
  await page.getByRole('button', { name: 'Change the answer to Email the client when a fee is waived?' }).click()
  await page.locator('[data-card="q3"]').getByRole('radio', { name: /Yes, a short notice/ }).waitFor()
  await see('A bulk waive of 100 invoices would lock the table for seconds.')
  if (await page.getByRole('button', { name: /^Build \d/ }).count()) throw new Error('Build is offered while an audit is open')
  await page.getByLabel(/Your answer to S3/).fill('Batch by 20, one transaction each')
  await page.getByRole('region', { name: /^Check:/ }).getByRole('button', { name: 'Answer', exact: true }).click()
})
await scene('After the split, Review is a step of its own: four parts, and no Build yet', async () => {
  await next.getByRole('button', { name: 'Review the plan' }).waitFor()
  await see('0 of 4 reviewed · the build starts after you approve it', next)
  await page.locator('.sf-track li[aria-current]').getByText('Plan').waitFor()
  await see('Review of the plan · 0 of 4 reviewed', review)
  for (const part of ['Spec', 'Design', 'Tasks', 'Work split']) await review.getByRole('list', { name: 'Parts of the plan' }).getByRole('button', { name: new RegExp(`^${part}`) }).waitFor()
  if (await page.getByRole('button', { name: /^Build \d/ }).count()) throw new Error('Build is offered before the plan is approved')
  if (!(await review.getByRole('button', { name: 'Approve and build' }).isDisabled())) throw new Error('Approve is open before every part was read')
})
await scene('Review the plan opens it in full screen; each part is marked good', async () => {
  await next.getByRole('button', { name: 'Review the plan' }).click()
  await full.waitFor()
  if (!/review=spec/.test(page.url())) throw new Error('full screen is not in the address')
  await full.locator('.plan-part-head').getByRole('button', { name: 'Looks good' }).click()
  await see('1 of 4 reviewed', full)
  await full.locator('.plan-part-head').getByRole('heading', { name: 'Design' }).waitFor()
  await full.locator('.plan-part-head').getByRole('button', { name: 'Looks good' }).click()
  await full.locator('.plan-part-head').getByRole('heading', { name: 'Tasks' }).waitFor()
  await see('plan.md', full)
})
await scene('A question on a row is answered by a copy of the lead and becomes a change request', async () => {
  await rail.getByRole('button', { name: /^Work split/ }).click()
  const row = full.locator('[data-row]', { hasText: 'S3 Bulk waive job' })
  await row.click()
  await row.getByRole('button', { name: 'Write on this row' }).click()
  await full.locator('.plan-new textarea').fill('Why does S3 wait for S1 only?')
  await full.locator('.plan-new').getByRole('button', { name: 'Ask Claude' }).click()
  await see('S3 only needs the waiver table', full)
  await full.getByRole('button', { name: 'Make this a change request' }).click()
  await see('review comment, not sent yet', full)
  await page.reload()
  await see('review comment, not sent yet', full)
  if (!(await bar.getByRole('button', { name: 'Approve and build' }).isDisabled())) throw new Error('Approve is open with a comment not sent')
})
await scene('Send review goes to the lead in one message; the thread is addressed by its reply', async () => {
  await bar.getByRole('button', { name: 'Send review (1)' }).click()
  await see(/Sent · /, full)
  await see('Claude answered', full)
  await full.getByRole('button', { name: 'Resolve' }).click()
  await see('Resolved', full)
})
await scene('Every part looks good after a reload, and Esc goes back to the page', async () => {
  await full.locator('.plan-part-head').getByRole('button', { name: 'Looks good' }).click()
  await full.locator('.plan-part-head').getByRole('heading', { name: 'Tasks' }).waitFor()
  await full.locator('.plan-part-head').getByRole('button', { name: 'Looks good' }).click()
  await see('Every part looks good.', full)
  await page.reload()
  await see('Every part looks good.', full)
  await page.keyboard.press('Escape')
  await full.waitFor({ state: 'hidden' })
  await see('Review of the plan · 4 of 4 reviewed', review)
  await see('Next: you, approve the plan', next)
})
await scene('Approve and build: the review is done and the build starts', async () => {
  await review.getByRole('button', { name: 'Approve and build' }).click()
  await see(/Next by itself: build/, next)
})
await scene('S1 builds in its own session; the others wait for the slice they need', async () => {
  await see(/Next by itself: build/, next)
  if (await review.count()) throw new Error('the review stays on the page after the build started')
  await see(/dev-vm/, sliceRow('Waiver model'))
  await see('waits for Part 1', sliceRow('Waive API'))
  await see('waits for Part 4', sliceRow('Activity-log entry'))
  await page.getByLabel('Machines', { exact: true }).getByText('anchor-mac').waitFor()
})
let slicesProject = 'standalone'
await scene('S1 is pushed: the Inbox asks before S2, S3 and S4 start', async () => {
  await page.waitForFunction(() => !document.querySelector('.sf-chat .sf-spin'), null, { timeout: 30_000 })
  await pushed([[15021, 'S1', 'Waiver model and migration']])
  await tick('next-slices')
  await tick('standalone')
  await tick('jobs')
  const asked = 'Part 1 opened its draft PR. Start Part 2, Part 3 and Part 4?'
  const { cards } = await api('/proposals')
  const card = cards.find((found) => found.title === asked)
  if (!card) throw new Error(`Autopilot does not ask to start the next slices: ${cards.map((found) => found.title).join(' | ')}`)
  slicesProject = card.project
  const { started } = (await api(`/work/item?id=${(await api(`/item?id=${item}`)).item.workId}`)).launch
  if (started.length !== 1) throw new Error(`${started.join(', ')} started without your yes`)
  await goWork()
  await see(asked)
})
await scene('You press Start, so S2, S3 and S4 start together on three machines', async () => {
  await page.locator('li, [data-row], article', { hasText: 'Part 1 opened its draft PR' }).last().getByRole('button', { name: 'Start', exact: true }).click()
  await go(`/?item=${item}`)
  for (const [title, machine] of [['Waive API', 'dev-vm'], ['Bulk waive job', 'anchor-mac'], ['Invoice page waive button', 'homebox']]) await sliceRow(title).getByText(new RegExp(machine)).waitFor({ timeout: 40_000 })
  await see('#15021', sliceRow('Waiver model'))
  const { agents } = await api(`/work/agents?id=${(await api(`/item?id=${item}`)).item.workId}`)
  if (agents.length !== 4) throw new Error(`${agents.length} sessions are open, not 4`)
})
await scene('Every machine is full, so S5 waits for room and starts nothing', async () => {
  await api('/autopilot', slicesProject === 'standalone' ? { standalone: { levels: { 'next-slices': 'self' } } } : { project: slicesProject, levels: { 'next-slices': 'self' } }, 'PUT')
  machinesFull(true)
  await pushed([[15022, 'S2', 'Waive API'], [15023, 'S3', 'Bulk waive job'], [15024, 'S4', 'Invoice page waive button']])
  await tick('next-slices')
  await see('waiting for room on a machine', sliceRow('Activity-log entry'))
  await see(/1 waiting for room|review S1/, next)
  await api('/machines/load?fresh=1')
  await page.reload()
  await page.getByLabel('Machines', { exact: true }).getByText(/full/).first().waitFor()
})
await scene('There is room again: S5 starts by itself, and with every PR the stage is Review', async () => {
  machinesFull(false)
  await tick('next-slices')
  await sliceRow('Activity-log entry').getByText(/homebox/).waitFor({ timeout: 40_000 })
  await pushed([[15025, 'S5', 'Activity-log entry']])
  await next.getByText(/Next: you, review Part 1 #15021 · blocks 4/).waitFor({ timeout: 20_000 })
  await page.locator('.sf-track li[aria-current]').getByText('Review').waitFor()
  await see('Stack · 5 PRs')
})
await finish()
