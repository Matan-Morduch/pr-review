// Flow "activity": see what the factory is doing. Runs, merging, timers, machines, the log and the week.
import assert from 'node:assert/strict'
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { startFlow } from './scene.mjs'

const folder = process.env.E2E_SANDBOX
if (!folder) throw new Error('Set E2E_SANDBOX to the folder of the sandbox (run.mjs does)')
const { page, scene, see, gone, go, api, tick, finish } = await startFlow('activity')

const tool = (name, input) => ({ name, input })
writeFileSync(
  path.join(folder, 'answers.json'),
  JSON.stringify([
    { match: 'Flow review run', tools: [tool('Read', { file_path: 'services/billing/return.go' }), tool('Edit', { file_path: 'services/billing/return.go' }), tool('Bash', { command: 'go test ./billing/...' })], delayMs: 300_000, text: 'Done.' },
    { match: 'Short run', delayMs: 5000, text: 'Done.' },
    { match: 'And keep the test', text: '**The test stays.** Only `go test` ran.' },
    { match: 'Investigate bug', tools: [tool('Grep', { pattern: 'lateFee' })], delayMs: 300_000, text: 'Done.' },
  ]),
)
const PR = 'anchor-g/mono#14737'
const row = (text) => page.locator('.sf-row').filter({ hasText: text }).first()
const chip = (name) => page.getByRole('group', { name: 'What to show' }).first().getByRole('button', { name, exact: true }).click()
const section = (name) => page.getByRole('list', { name, exact: true })
const activityLink = page.getByRole('navigation', { name: 'Places' }).getByRole('link', { name: /Activity/ })

const { review } = await api(`/review?ref=${encodeURIComponent(PR)}`)
await api(`/claude/run?ref=${encodeURIComponent(PR)}`, { kind: 'review', prompt: 'Flow review run', path: review.target.cwd, sessionId: review.target.sessionId, resume: true })
await api('/jobs?ticket=ANCR-5737', { kind: 'investigate', subject: 'ANCR-9112', input: { bug: 'ANCR-9112', title: 'Late fee rounding' } })
for (let tries = 0; tries < 40 && !(await api('/activity')).runs.some((run) => run.what === 'Investigate' && run.state === 'running'); tries += 1) await new Promise((resolve) => setTimeout(resolve, 250))
await api('/jobs?ticket=ANCR-5737', { kind: 'fix', subject: 'ANCR-9112', input: { bug: 'ANCR-9112', title: 'Late fee rounding' } })

await scene('Activity shows what runs, what waits and what today cost', async () => {
  await go('/?at=inbox')
  await activityLink.click()
  await see(/^Running$/)
  for (const label of [/^Queued/, /^Autopilot runs · of 60/, /^Cost · of \$40/]) await see(label)
  await see('Autopilot on')
  await section('Now').waitFor()
  // CI of today: the minutes are the value, what waits is beside the label.
  await see('CI today · 2 wait')
  await see(/^\d+ min$/)
  await activityLink.getByLabel('work is running').waitFor()
  assert.doesNotMatch(await activityLink.innerText(), /\d/, 'Activity never shows a number in the sidebar')
})
await scene('Now: what, on what, machine, time and what it may write', async () => {
  const run = section('Now').locator('.sf-row').filter({ hasText: 'Review run · #14737 S3 Ad-hoc return flow' })
  await see(/dev-vm · .* · 3 tool calls/, run)
  await see('writes code', run)
  await see('read-only', section('Now').locator('.sf-row').filter({ hasText: /Investigate · Late fee rounding.*Return an ad-hoc invoice ANCR-5737 › ANCR-9112/ }))
  const waiting = section('Queued').locator('.sf-row').filter({ hasText: /Draft fix · Late fee rounding.*ANCR-9112/ })
  await see(/starts when "Investigate .*" ends/, waiting)
})
const sheet = page.getByRole('dialog')
await scene('Open the review run', async () => {
  await row('Review run · #14737').getByRole('button', { name: 'Open' }).click()
  await sheet.getByRole('log').waitFor()
})
await scene('The run opens as its transcript, with Message and Retry', async () => {
  await see('Read services/billing/return.go', sheet)
  await see('Bash go test ./billing/...', sheet)
  await sheet.getByRole('button', { name: 'The whole session' }).click()
  await see('Flow review run', sheet)
  await sheet.getByRole('button', { name: 'Only this turn' }).click()
  await sheet.getByLabel('Message this run').fill('Keep the old name')
  await page.reload()
  assert.equal(await sheet.getByLabel('Message this run').inputValue(), 'Keep the old name', 'a half-written message survives a reload')
  await sheet.getByRole('button', { name: 'Message', exact: true }).click()
  await see(/Your message waits for this turn to end/, sheet)
  await sheet.getByRole('button', { name: 'Take it back' }).click()
  await gone(/Your message waits for this turn to end/, sheet)
  assert.equal(await sheet.getByLabel('Message this run').inputValue(), 'Keep the old name')
})
await scene('Stop keeps the transcript, Retry starts it again', async () => {
  await sheet.getByRole('button', { name: 'Stop', exact: true }).click()
  await see(/Stopped by you/, sheet)
  await see('Read services/billing/return.go', sheet)
  await page.keyboard.press('Escape')
  await see(/stopped \d\d:\d\d/, row('Review run · #14737'))
  await row('Review run · #14737').getByRole('button', { name: 'Open' }).click()
  await see('Read services/billing/return.go', sheet)
  await sheet.getByRole('button', { name: 'Retry' }).click()
  await sheet.getByRole('button', { name: 'Stop', exact: true }).waitFor()
  await page.keyboard.press('Escape')
  await section('Now').locator('.sf-row').filter({ hasText: 'Review run · #14737' }).waitFor()
})
await scene('A message to a working run is sent when its turn ends', async () => {
  const other = 'anchor-g/mono#14738'
  const { target } = (await api(`/review?ref=${encodeURIComponent(PR)}`)).review
  await api(`/review?ref=${encodeURIComponent(other)}`, { target: { ...target, sessionId: crypto.randomUUID() }, cycles: [], chat: [], questions: [], nextCommentId: 1, handledRuns: [], revision: 1 }, 'PUT')
  const { review } = await api(`/review?ref=${encodeURIComponent(other)}`)
  await api(`/claude/run?ref=${encodeURIComponent(other)}`, { kind: 'review', prompt: 'Short run', path: review.target.cwd, sessionId: review.target.sessionId, resume: true })
  await go(`/?at=activity&run=${encodeURIComponent(other)}`)
  await sheet.getByLabel('Message this run').fill('And keep the test')
  await sheet.getByRole('button', { name: 'Message', exact: true }).click()
  await see(/Your message waits for this turn to end/, sheet)
  await see('The test stays.', sheet)
  assert.doesNotMatch(await sheet.getByRole('log').innerText(), /\*\*|`/, 'what Claude wrote is shown as text, not as markdown')
  await gone(/Your message waits for this turn to end/, sheet)
  await page.keyboard.press('Escape')
})
await scene('Merging: one PR at a time with its steps, and Stop merging', async () => {
  await chip('Merging')
  await see('Nothing merges except through this queue')
  const current = row('#14736 S2 Event readers')
  await see(/Rebase/, current)
  await see('Merging', current)
  await see('ANCR-5737', current)
  await row('#14166').getByRole('link', { name: 'Resolve' }).waitFor()
  await current.getByRole('button', { name: 'Stop merging' }).click()
  await see('Your approval stays')
  await gone('#14736 S2 Event readers', section('Merge queue'))
  assert.ok((await api(`/review?ref=${encodeURIComponent('anchor-g/mono#14736')}`)).review.approval, 'the approval is kept')
})
await scene('Watching: every timer with its last and next tick, missed ones in red', async () => {
  await api('/sandbox/stall?name=jobs&ticks=3', {})
  await tick('merge-queue')
  await chip('Watching')
  await see('Jobs timer missed 3 ticks')
  await see(/last tick 3 min ago · should tick every minute · also in the Inbox/)
  await see(/last tick \d+ s ago/, row('Merge queue'))
  await see(/next in/, row('Machine logins'))
  await see(/#14734 · S1 Story 1 test and the return.*ANCR-5790/s, section('Rollouts'))
  await see(/Product confirms the history window/, section('Waits'))
  await see('Return an ad-hoc invoice', section('Scheduled reads').locator('.sf-row').filter({ hasText: 'Spec check' }).filter({ hasText: 'ANCR-5737' }))
  await see('Return an ad-hoc invoice', section('Scheduled reads').locator('.sf-row').filter({ hasText: 'Improvement scan' }).filter({ hasText: 'ANCR-5737' }))
})
await scene('A missed timer is a red mark in the sidebar and a row in the Inbox, never a number', async () => {
  await page.reload()
  await activityLink.getByLabel('something failed').waitFor()
  await page.getByRole('navigation', { name: 'Places' }).getByRole('link', { name: /Inbox/ }).waitFor()
  const inInbox = async () => (await api('/inbox')).blocked.some((entry) => /^Jobs timer missed \d ticks$/.test(entry.title))
  for (let tries = 0; tries < 30 && !(await inInbox()); tries += 1) await page.waitForTimeout(500)
  assert.ok(await inInbox(), 'the Inbox says it too')
  assert.doesNotMatch(await activityLink.innerText(), /\d/)
})
await scene('Machines: an unreachable one is its own state', async () => {
  mkdirSync(path.join(folder, 'down'), { recursive: true })
  writeFileSync(path.join(folder, 'down', 'homebox'), '')
  await api('/activity/machines?fresh=1')
  await chip('Machines')
  await see(/\d runs? · CPU \d+%/, row('dev-vm'))
  await see('Up', row('dev-vm'))
  await see('investigations run here', row('anchor-mac'))
  await see('homebox is not answering')
  await see(/Unreachable since \d\d:\d\d · .* waits? for it/, page.locator('[data-row="machine:homebox"]'))
  rmSync(path.join(folder, 'down', 'homebox'))
  await page.getByRole('button', { name: 'Check again' }).click()
  await see('Up', row('homebox'))
})
await scene('The Log has every write and where it wrote; Undo moves the ticket back', async () => {
  const state = () => JSON.parse(readFileSync(path.join(folder, 'world.json'), 'utf8')).tickets.find((ticket) => ticket.id === 'ANCR-5790').state
  await api('/ticket/move?ticket=ANCR-5737', { ticket: 'ANCR-5790', state: 'Ready for QA' })
  assert.equal(state(), 'Ready for QA')
  await chip('Log')
  const move = row('Moved ANCR-5790 to Ready for QA')
  await see(/Linear · (\w{3} )?\d\d:\d\d/, move)
  await page.getByLabel('Filter the log').fill('ANCR-5790')
  await page.reload()
  assert.equal(await page.getByLabel('Filter the log').inputValue(), 'ANCR-5790', 'the filter survives a reload')
  await move.getByRole('button', { name: 'Undo' }).click()
  await see(/undone \d\d:\d\d/, move)
  assert.equal(state(), 'In Review')
})
await scene('Waiting to send: a message can still be stopped', async () => {
  const item = { id: 'send-1', key: 'handover:ANCR-9112', action: 'handover', project: 'ANCR-5737', subject: 'ANCR-9112', title: 'Hand ANCR-9112 over to Dana Frontend', why: 'a frontend bug, confident', doing: { type: 'job', request: { kind: 'handover', subject: 'ANCR-9112', input: {} } }, message: true, queuedAt: new Date().toISOString(), state: 'waiting' }
  writeFileSync(path.join(folder, 'data', 'send-queue.json'), JSON.stringify({ items: [item] }))
  await chip('Waiting to send')
  await page.reload()
  const line = row('Hand ANCR-9112 over to Dana Frontend')
  await see(/written \d\d:\d\d by Autopilot · goes out/, line)
  await line.getByRole('button', { name: 'Cancel' }).click()
  await see('Nothing waits to go out')
})
await scene('Pause all stops what starts by itself, and starts it again', async () => {
  const main = page.getByRole('main')
  await main.getByRole('button', { name: 'Pause all' }).click()
  await see('Autopilot paused', main)
  await see('Autopilot paused', page.getByRole('navigation', { name: 'Places' }))
  assert.ok((await api('/autopilot')).paused)
  await page.getByRole('navigation', { name: 'Places' }).getByRole('button', { name: 'Resume' }).click()
  await see('Autopilot on', main)
  assert.equal((await api('/autopilot')).paused, null)
})
await scene('This week: the factory measures beside last week', async () => {
  await chip('This week')
  for (const name of ['Clicks per PR', 'Wait in the Inbox', 'Check on demo fail rate', 'Cost per merged PR', 'Double runs']) await see(/last week: /, row(name))
})
for (const run of (await api('/activity')).runs.filter((entry) => entry.can.stop)) await api('/activity/stop', { id: run.id })
await finish()
