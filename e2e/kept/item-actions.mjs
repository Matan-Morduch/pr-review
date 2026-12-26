// The buttons of the item page that no flow of the flow player presses, clicked for real in a sandbox.
//   npx vite build && E2E_PORT=5409 node e2e/factory/run.mjs --kept item-actions
import { answers, changeData, changeWorld, json, outward } from '../answers.mjs'
import { startFlow } from '../factory/scene.mjs'

const fix = (number) => ({ prUrl: `https://github.com/anchor-g/mono/pull/${number}`, branch: `fix-${number}`, worktree: '/tmp', summary: 'Round by the currency.', tested: 'unit tests' })
answers([
  { match: 'Matan asked to revert it', text: json('Opened.', fix(14803)) },
  { match: '^(This task|Fix backend bug ANCR-9112)', text: json('Fixed again.', fix(14802)) },
  { match: 'End your answer with one line of JSON and nothing after it: ..posted', text: json('Posted.', { posted: 'https://sandbox.slack.com/archives/C1/p1700000000000950' }) },
  { match: 'a fresh lead|take over|took over', text: 'I have read the spec and the notes. I know where the stack stands.' },
])
const { page, scene, see, go, api, finish } = await startFlow('item-actions', { width: 1440, height: 900 })
const next = page.locator('.sf-next')
const dialog = page.getByRole('dialog')
const menu = async (name) => {
  await page.getByRole('button', { name: 'More for this item' }).click()
  await page.locator('.sf-menu-list').getByRole('button', { name, exact: true }).click()
}
const until = async (what, check) => {
  for (let tries = 0; tries < 100; tries += 1) {
    if (await check()) return
    await page.waitForTimeout(250)
  }
  throw new Error(`Did not happen: ${what}`)
}
const jobs = async (kind) => (await api('/jobs?ticket=ANCR-5737')).jobs.filter((job) => job.kind === kind && job.subject === 'ANCR-9112')
const at = new Date(Date.now() - 600_000).toISOString()

// The fix of ANCR-9112 merged, and its check on demo failed.
changeWorld((world) => {
  if (!world.prs.some((pr) => pr.number === 14790)) world.prs.push({ repo: 'anchor-g/mono', number: 14790, title: 'Round late fees by the currency [ANCR-9112]', base: 'master', head: 'fix-late-fee', sha: 'c'.repeat(40), files: [], checks: 'SUCCESS' })
  Object.assign(world.prs.find((pr) => pr.number === 14790), { state: 'MERGED', mergedAt: at, updatedAt: at, draft: false })
  const ticket = world.tickets.find((candidate) => candidate.id === 'ANCR-9112')
  ticket.prs = [...new Set([...(ticket.prs ?? []), 'anchor-g/mono#14790'])]
})
const failedCheck = { id: 'a1a1a1a1-0000-4000-8000-000000000001', ticket: 'ANCR-5737', kind: 'verify', subject: '#14790', input: { bugs: 'ANCR-9112', pr: '14790' }, state: 'done', by: 'app', createdAt: at, startedAt: at, finishedAt: at, result: { fixed: false, rolledOut: true, detail: '1.234 KWD still shows 1.24' }, answer: '', seen: false }
changeData('jobs.json', (data) => void data.jobs.push(failedCheck))
await api('/hub?fresh=1')

await scene('Fix again starts one fix in the same session, with what went wrong', async () => {
  await go('/?item=bug:ANCR-9112')
  await see('Next: you, fix again (try 2 of 3) or revert #14790', next)
  await next.getByRole('button', { name: 'Fix again' }).dblclick()
  await until('the fix ran', async () => (await jobs('fix')).some((job) => job.state === 'done' && /14802/.test(JSON.stringify(job.result))))
  const asked = outward().filter((entry) => /^(This task|Fix backend bug ANCR-9112)/.test(entry.prompt ?? ''))
  if (asked.length !== 1 || !/1\.234 KWD still shows 1\.24/.test(asked[0].prompt)) throw new Error(`${asked.length} fixes started, or without the failed case`)
})
await scene('Revert asks first, then opens a revert PR and merges nothing', async () => {
  changeData('jobs.json', (data) => void (data.jobs = data.jobs.filter((job) => job.kind !== 'fix' || job.subject !== 'ANCR-9112')))
  await page.reload()
  await next.getByRole('button', { name: 'Revert #14790' }).click()
  await see(/merges only through the queue, after you approve/, dialog)
  if (outward().some((entry) => /asked to revert it/.test(entry.prompt ?? ''))) throw new Error('the revert started before the confirm')
  await dialog.getByRole('button', { name: 'Open the revert PR' }).click()
  await until('the revert ran', async () => (await jobs('revert')).some((job) => job.state === 'done'))
  if (outward().some((entry) => entry.action === 'merge')) throw new Error('something was merged')
})
await scene('Hold a bug: another part is still open; End the hold takes it off', async () => {
  await menu('Hold…')
  await dialog.getByLabel('What it waits for').fill('the frontend part')
  await dialog.getByRole('button', { name: 'Hold', exact: true }).click()
  await until('the hold is set', async () => (await api('/automation?ticket=ANCR-5737')).holds['ANCR-9112'] === 'the frontend part')
  await menu('End the hold')
  await until('the hold is off', async () => (await api('/automation?ticket=ANCR-5737')).holds['ANCR-9112'] === undefined)
})
await scene('Hold a feature: it goes quiet, says why, and comes back', async () => {
  await go('/?item=feature:ANCR-6668')
  await see(/Next: you, /, next)
  await menu('Hold…')
  await dialog.getByLabel('What it waits for').fill('after the release')
  await dialog.getByRole('button', { name: 'Hold', exact: true }).click()
  await see('On hold: after the release', next)
  await next.getByRole('button', { name: 'End the hold' }).click()
  await see(/Next: you, /, next)
})
await scene('Wait for an answer, then stop waiting', async () => {
  await menu('Wait for an answer…')
  await dialog.getByLabel('What you wait for').fill('Product confirms the copy')
  await dialog.getByLabel(/Slack thread/).fill('https://sandbox.slack.com/archives/C1/p1700000000000940')
  await dialog.getByRole('button', { name: 'Wait', exact: true }).click()
  await see('Waiting: Product confirms the copy', next)
  await menu('Wait for an answer…')
  await dialog.getByRole('button', { name: 'Stop waiting' }).click()
  await see(/Next: you, /, next)
})
await scene('Nobody answered in time: the ping is shown, and goes out once you send it', async () => {
  await api('/waits', { ticket: 'ANCR-6668', reason: 'Product confirms the copy', thread: 'https://sandbox.slack.com/archives/C1/p1700000000000940', days: 7, onTicket: false }, 'PUT')
  changeData('waits.json', (data) => void data.waits.filter((wait) => wait.ticket === 'ANCR-6668').forEach((wait) => Object.assign(wait, { state: 'timeout', ping: 'Hi, a friendly ping on this one' })))
  await page.reload()
  await see('Next: you, no answer yet, send a reminder', next)
  await next.getByRole('button', { name: 'Write the reminder' }).click()
  await dialog.getByLabel('The reminder').fill('Hi, could you confirm the copy?')
  await dialog.getByRole('button', { name: 'Send the reminder' }).click()
  await until('one ping went out', async () => outward().filter((entry) => /could you confirm the copy/.test(entry.prompt ?? '')).length === 1)
})
await scene('A fresh lead: new session, the old one stays readable in Sessions', async () => {
  await go('/?item=feature:ANCR-5737')
  const id = (await api('/item?id=feature:ANCR-5737')).item.workId
  const before = (await api(`/work/item?id=${id}`)).sessionId
  await page.getByRole('button', { name: 'More for this item' }).waitFor()
  await menu('Start a new conversation')
  await until('the session is new', async () => (await api(`/work/item?id=${id}`)).sessionId !== before)
  await page.getByLabel('Message').fill('Where do we stand?')
  await page.getByRole('button', { name: 'Send', exact: true }).click()
  await page.getByLabel('Conversation').getByText(/made-up answer|know where the stack stands/).first().waitFor({ timeout: 30_000 })
  await menu('Conversations')
  await see('Earlier conversation 1', dialog)
  await see('Claude on the project', dialog)
  await dialog.getByRole('button', { name: 'Close', exact: true }).click()
})
await scene('An alert turns into an idea and keeps its conversation', async () => {
  const { item } = await api('/item?id=bug:ANCR-9078')
  const before = await api(`/work/item?id=${item.workId}`)
  await go('/?item=bug:ANCR-9078')
  await menu('Turn into an idea')
  await page.locator('.sf-item-head').getByText('Idea', { exact: true }).waitFor()
  const after = await api(`/work/item?id=${item.workId}`)
  if (after.kind !== 'idea' || after.sessionId !== before.sessionId || !/token expired/.test(after.notes)) throw new Error('the conversation or what was found is gone')
})
await finish()
