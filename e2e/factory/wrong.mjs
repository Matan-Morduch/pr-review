import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { answers, json } from '../answers.mjs'
import { startFlow } from './scene.mjs'

const { page, scene, see, gone, go, goWork, api, tick, shot, finish } = await startFlow('wrong')
const root = process.env.E2E_SANDBOX
const FEATURE = 'ANCR-5737'
const BUG = 'ANCR-9112'
const FIX = 14790
const next = page.locator('.sf-next').first()
const dialog = page.getByRole('dialog')
// The timeline is in Activity: History in ⋯ opens it for this item.
const history = async (check) => {
  const back = page.url()
  await page.getByRole('button', { name: 'More for this item' }).click()
  await page.getByRole('link', { name: /^History \(\d+\)$/ }).click()
  await check()
  await page.goto(back)
}
const row = (text) => page.locator('.sf-row').filter({ hasText: text }).first()
const fenced = (value) => `Done.\n\n\`\`\`json\n${JSON.stringify(value)}\n\`\`\``
const ago = (hours) => new Date(Date.now() - hours * 3_600_000).toISOString()
const until = async (what, check) => {
  for (let tries = 0; tries < 80; tries += 1) {
    if (await check()) return
    await page.waitForTimeout(250)
  }
  throw new Error(`Did not happen: ${what}`)
}
// What happens outside the app: somebody files a ticket in Linear, or writes on GitHub.
const outside = (change) => {
  const file = path.join(root, 'world.json')
  const world = JSON.parse(readFileSync(file, 'utf8'))
  change(world)
  writeFileSync(file, JSON.stringify(world))
}
const jobs = async (kind) => (await api(`/jobs?ticket=${FEATURE}`)).jobs.filter((job) => job.kind === kind)
const done = (kind, about) => until(`${kind} of ${about} is done`, async () => (await jobs(kind)).some((job) => job.state === 'done' && JSON.stringify([job.subject, job.input]).includes(about)))

answers([
  { match: '^Investigate bug ticket ANCR-9130', text: json('Two causes fit.', { area: 'backend', sure: false, summary: 'The payout stays in Pending after the bank confirmed it. The logs support two causes, and a fix for the wrong one would hide the real one.', causes: [{ cause: 'The Column webhook arrived late', evidence: 'the log shows it 41 minutes after the transfer' }, { cause: 'The payout retry job skipped it', evidence: 'no run of the job names this payout' }], next: 'read the retry job runs of the last 7 days', example: '' }) },
  { match: '^Investigate bug ticket ANCR-9120', text: json('Found it.', { area: 'frontend', sure: true, summary: 'The total on the invoice page ignores the discount.', example: '' }) },
  { match: '^The fix for ANCR-9112 \\(pull request #14790\\)', text: json('Checked.', { fixed: false, rolledOut: true, detail: '3-decimal currencies still round up: 1.234 KWD shows 1.24.', branch: 'devtest/ANCR-9112', video: 'late-fee.mp4', cases: [{ id: 'TC-001', title: 'Late fee of a 3-decimal currency', passed: false, note: 'shows 1.24', media: [{ file: 'late-fee.mp4', caption: 'the fee rounds up' }] }] }) },
  { match: '^Restack these stacked PR branches', text: fenced({ results: [{ pr: 14738, status: 'conflict', note: 'S3 renamed returnInvoice, S4 still calls the old name', files: ['services/billing/return.go'], excerpt: '<<<<<<< ret-s3\n\treturn returnAdHocInvoice(ctx, inv)\n=======\n\treturn returnInvoice(ctx, inv)\n>>>>>>> ret-s4' }, { pr: 14739, status: 'not-reached', note: 'waits for #14738' }] }) },
  {
    match: 'must be rebased onto `origin/ret-s3`',
    delayMs: 1500,
    push: { number: 14738, name: 'resolve', set: { behindParent: false }, files: [{ path: 'services/billing/page.go', status: 'added', patch: '@@ -0,0 +1,3 @@\n+package billing\n+\n+func returnFromPage() { returnAdHocInvoice() }', content: 'package billing\n\nfunc returnFromPage() { returnAdHocInvoice() }\n' }] },
    text: fenced({ resolved: true, summary: 'S4 now calls returnAdHocInvoice, the new name from S3.', ranges: [{ path: 'services/billing/page.go', start: 3, end: 3 }] }),
  },
])
outside((world) =>
  world.tickets.push(
    { id: 'ANCR-9130', title: 'Payout stuck in Pending', state: 'Todo', parent: FEATURE, labels: ['Bug'], creator: 'Quinn Tester', createdAt: ago(1) },
    { id: 'ANCR-9120', title: 'The invoice page ignores the discount', state: 'Todo', parent: FEATURE, labels: ['Bug'], creator: 'Quinn Tester', createdAt: ago(1) },
  ),
)

/* ---------- before the flow: Autopilot is trusted with fixes, and the fix of ANCR-9112 was merged ---------- */
await api('/hub?fresh=1')
await api(`/automation/poll?ticket=${FEATURE}`, {})
await api('/autopilot', { project: FEATURE, levels: { fix: 'self', handover: 'self', move: 'self' } }, 'PUT')
await tick('jobs')
for (const bug of [BUG, 'ANCR-9130', 'ANCR-9120']) await done('investigate', bug)
await tick('jobs')
await done('fix', BUG)
await go(`/?pr=${FIX}`)
// Autopilot prepares the review by itself: the app reads GitHub as soon as the fix has a pull request.
await until('the review is prepared', async () => {
  await tick('jobs')
  return page.getByRole('button', { name: 'Viewed, next step' }).first().isVisible()
})
await page.getByRole('button', { name: 'Viewed, next step' }).first().click()
await page.getByRole('button', { name: /^approve and merge/i }).first().click({ timeout: 20_000 })
await until('the merge', async () => {
  await tick('merge-queue')
  return (await api('/merge-queue')).entries.some((entry) => entry.number === FIX && entry.state === 'merged')
})

await scene('The fix merged, but the check on demo failed', async () => {
  await until('the rollout watch', async () => (await api(`/automation?ticket=${FEATURE}`)).rollouts.some((rollout) => rollout.number === FIX))
  await api(`/automation/rollouts?ticket=${FEATURE}`, { action: 'recheck', ids: [`anchor-g/mono#${FIX}`] })
  await until('it is on demo', async () => (await api(`/automation?ticket=${FEATURE}`)).rollouts.some((rollout) => rollout.number === FIX && rollout.state === 'on-demo'))
  await tick('jobs')
  await done('verify', String(FIX))
  await go(`/?item=bug:${BUG}`)
  await history(async () => {
    const failed = page.getByRole('list', { name: 'Timeline' }).locator('.sf-row').filter({ hasText: 'Check on demo failed' })
    await failed.getByText(/3-decimal currencies still round up.*what failed: Late fee of a 3-decimal currency/).waitFor()
    await failed.getByRole('link', { name: 'Watch the video' }).waitFor()
  })
})

await scene('That drops "Fix bugs it is sure about" back to Ask me', async () => {
  await page.getByRole('button', { name: /^Autopilot/ }).first().click()
  await see(/Back to Ask me: .*demo/)
  const fix = page.getByRole('group', { name: 'Fix bugs it is sure about', exact: true })
  if ((await fix.getByRole('button', { name: 'Ask me', exact: true }).getAttribute('aria-pressed')) !== 'true') throw new Error('It is not on Ask me')
})

await scene('The bug asks you: fix again, or revert', async () => {
  await go(`/?item=bug:${BUG}`)
  await see(`Next: you, fix again (try 2 of 3) or revert #${FIX}`, next)
  await next.getByRole('button', { name: `Revert #${FIX}` }).click()
  await dialog.getByRole('button', { name: /Cancel|Not now/ }).first().click()
  await next.getByRole('button', { name: 'Fix again' }).waitFor()
})

await scene('When Claude is not sure, it does not guess a fix', async () => {
  await go('/?item=bug:ANCR-9130')
  await see('Next: you, pick a way forward · Claude is not sure', next)
  await see('Two causes fit what Claude found; no fix is written', next)
  const ways = page.getByRole('list', { name: 'Ways forward' })
  await see('Look deeper: read the retry job runs of the last 7 days', ways)
  await see('Claude suggests', ways)
  await see('Cause 2: The payout retry job skipped it', ways)
  if ((await jobs('fix')).some((job) => job.subject === 'ANCR-9130')) throw new Error('A fix was started')
})

await scene('A stack update hits a conflict and pushes nothing', async () => {
  await go(`/?item=feature:${FEATURE}`)
  await page.getByRole('button', { name: 'Update the stack…' }).first().click()
  await dialog.getByRole('button', { name: /^Update \d PRs/ }).click()
  await until('the Inbox knows', async () => (await api('/inbox')).blocked.some((blocked) => blocked.rule === 'update-stopped' && blocked.pr?.number === 14738))
  await goWork()
  await row('Update stopped · #14738').getByRole('link', { name: 'Open', exact: true }).click()
  await page.waitForURL(/pr=/)
  await see('Update stopped · conflict')
  await see(/#14738 was not changed: nothing was pushed. #14739 waits too/)
  await page.getByRole('button', { name: 'Show the conflict' }).click()
  await see(/returnAdHocInvoice\(ctx, inv\)/)
})

await scene('Let Claude resolve it, and review only the resolution', async () => {
  await page.getByRole('button', { name: 'Let Claude resolve it' }).click()
  await see('Claude is working')
  await page.getByText('The conflict Claude resolved').first().waitFor({ timeout: 20_000 })
  await see(/S4 now calls returnAdHoc/)
  await see(/returnFromPage/)
  if ((await api('/updates')).stopped.length > 0) throw new Error('It still says stopped')
})

await scene('Messages to people wait before they go out', async () => {
  await tick('jobs')
  await go('/?at=activity&view=waiting')
  await see(/Waiting to send · \d+ · you can still stop these/)
  const waiting = row('Hand ANCR-9120 over to Dana Frontend')
  await waiting.getByText(/written .* by Autopilot · goes out/).waitFor()
  await waiting.getByRole('button', { name: 'Read' }).click()
  await see(/Hi Dana, can you take ANCR-9120\?/, dialog)
  await see(/The total on the invoice page ignores the discount/, dialog)
  await dialog.getByRole('button', { name: 'Let it go out' }).click()
})

await scene('A wrong move: Undo puts the ticket back', async () => {
  // The story of ANCR-5790 is checked once more. Its maker is not QA, so Autopilot moves it on to Done.
  await api(`/jobs?ticket=${FEATURE}`, { kind: 'verify', subject: '#14734', input: { bugs: 'ANCR-5790', pr: '14734' } })
  await until('the check', async () => (await jobs('verify')).some((job) => job.subject === '#14734' && job.state === 'done' && job.by === 'you'))
  await tick('jobs')
  await until('the move', async () => (await api('/events?types=ticket.moved')).events.some((event) => event.ticket === 'ANCR-5790' && event.data.to === 'Done'))
  await go('/?at=activity&view=history')
  await row('Moved ANCR-5790 to Done').getByRole('button', { name: 'Undo move' }).click()
  await see('Moved ANCR-5790 to Ready for QA')
})

await scene('One click sets that row to Ask me', async () => {
  const undone = row('Moved ANCR-5790 to Done')
  await undone.getByRole('button', { name: 'Set this to Ask me' }).click()
  await undone.getByText('Asks you first').waitFor()
  const { project } = await api(`/autopilot?project=${FEATURE}`)
  if (project.levels.move !== 'ask') throw new Error(`The row is on ${project.levels.move}`)
})

await scene('A new bug on a closed feature asks first: Ignore leaves it closed, Reopen brings it back', async () => {
  await go('/?item=feature:ANCR-7001')
  await page.getByRole('button', { name: 'More' }).first().click()
  await page.getByRole('button', { name: 'Archive', exact: true }).click()
  await until('it is archived', async () => (await api('/item?id=feature:ANCR-7001')).item.group === 'archived')
  const asks = page.locator('[data-row]', { hasText: 'New bug on a closed feature' })
  const isClosed = async () => (await api('/item?id=feature:ANCR-7001')).item.group === 'archived'
  outside((world) => {
    world.tickets.find((ticket) => ticket.id === 'ANCR-7001').completedAt = ago(73)
    world.tickets.push({ id: 'ANCR-9139', title: 'The note field is too small', state: 'Todo', labels: ['Bug'], creator: 'Quinn Tester', createdAt: ago(0.2), description: 'Started with #13001.' })
  })
  await tick('reopened')
  await goWork()
  await asks.getByText(/ANCR-9139 points at #13001.*was closed 3 days ago/).waitFor()
  if (!(await isClosed())) throw new Error('The feature was opened without asking')
  await shot('reopen-ask')
  await asks.getByRole('button', { name: 'Ignore' }).click()
  await asks.waitFor({ state: 'detached' })
  if (!(await isClosed())) throw new Error('Ignore opened the feature')
  outside((world) => {
    world.tickets.push({ id: 'ANCR-9140', title: 'A note is gone after the client is renamed', state: 'Todo', labels: ['Bug'], creator: 'Quinn Tester', createdAt: ago(0.1), description: 'Started with #13001.' })
  })
  await tick('reopened')
  await goWork()
  await asks.getByText(/ANCR-9140 points at #13001.*was closed 3 days ago/).waitFor()
  await asks.getByRole('button', { name: 'Reopen' }).click()
  const back = page.locator('[data-row]', { hasText: 'Reopened' }).first()
  await back.getByText(/ANCR-9140 points at #13001/).waitFor()
  // A row that just moved ignores clicks for a moment (src/lib/movedRow.ts).
  await page.waitForTimeout(800)
  await back.getByRole('link', { name: 'Open' }).click()
  await see('Next: you, look at ANCR-9140, which reopened this', next)
  await page.locator('.sf-track li[aria-current]').getByText('Verify').waitFor()
})

await scene('A machine stops answering: new work goes elsewhere, its work waits or is redone there', async () => {
  mkdirSync(path.join(root, 'down'), { recursive: true })
  writeFileSync(path.join(root, 'down', 'homebox'), '')
  await api('/activity/machines?fresh=1')
  await go('/?at=activity')
  await see('homebox does not answer')
  await see(/the other machines carry on/)
  await page.locator('[data-row="machine:homebox"]').getByRole('link', { name: 'Open' }).click()
  await page.waitForURL(/section=machines/)
  await page.locator('[data-row="machine:homebox"]').getByRole('button', { name: 'Check again' }).click()
  await see(/Does not answer since .* · Bulk create: pricing from history.* for it/, page.locator('[data-row="machine:homebox"]'))
  await see(/new work goes here for now/)
  await page.getByRole('button', { name: 'Move to another machine…' }).click()
  await see('The branch as it is on GitHub. Claude does again what was not pushed.', dialog)
  await see(/If you want to keep it, wait until homebox is back/, dialog)
  await see(/The conversations with Claude/, dialog)
  await dialog.getByLabel('ANCR-5737 Return an ad-hoc invoice').uncheck()
  const move = dialog.getByRole('button', { name: /^Move to (dev-vm|anchor-mac)/ })
  const to = /^Move to (\S+)/.exec(await move.innerText())[1]
  await move.click()
  await see('Restored from GitHub. What was not pushed has to be done again', dialog)
  // Nothing was pushed early: the unfinished files are on homebox only, and GitHub has branches and nothing else.
  const { target } = JSON.parse(readFileSync(path.join(root, 'data', 'anchor-g__mono__14140.review.json'), 'utf8'))
  if (!target.worktree.includes(`/home/${to}/`) || existsSync(path.join(target.worktree, 'history_price.go'))) throw new Error(`Wrong worktree after the move: ${target.worktree}`)
  if (!existsSync(path.join(root, 'home', 'homebox', 'wt', '14140', 'history_price.go'))) throw new Error('The unfinished file is gone from homebox')
  const refs = execFileSync('git', ['-C', path.join(root, 'origin', 'anchor-g', 'mono'), 'for-each-ref', '--format=%(refname)'], { encoding: 'utf8' }).trim().split('\n')
  // refs/pull is what GitHub keeps of each PR; nobody can push there.
  if (refs.some((ref) => !/^refs\/(heads\/|pull\/\d+\/head$)/.test(ref))) throw new Error(`Something else was pushed: ${refs.join(', ')}`)
  await dialog.getByRole('button', { name: 'Close' }).click()
  await gone(/Bulk create: pricing from history/, page.locator('[data-row="machine:homebox"]'))
  rmSync(path.join(root, 'down', 'homebox'))
})

await scene('Teammates count too', async () => {
  outside((world) => {
    const pr = (number) => world.prs.find((candidate) => candidate.number === number)
    pr(14737).reviews = [{ id: 1, author: 'dana-dev', state: 'CHANGES_REQUESTED', body: 'The return should keep the original invoice number', at: ago(0.3) }]
    pr(14737).reviewDecision = 'CHANGES_REQUESTED'
    pr(14739).comments = [{ id: 2, author: 'dana-dev', body: 'Nice, shorter than before.', at: ago(0.2) }]
  })
  await api('/inbox/refresh', {})
  await goWork()
  await see(/Changes requested by dana-dev · #14737/)
  await see(/The return should keep the original invoice number/)
  const { blocked, fresh } = await api('/inbox')
  if (!blocked.some((entry) => entry.rule === 'changes-requested')) throw new Error('The change request is not under Needs you')
  if (!fresh.some((entry) => entry.rule === 'teammate-comment' && entry.pr.number === 14739)) throw new Error('The comment is not under New for you')
  await row('Changes requested by dana-dev').getByRole('link', { name: 'Open' }).click()
  await page.getByRole('region', { name: 'State of this PR' }).getByRole('button', { name: /^\d+ more/ }).click()
  await see('Changes requested by a teammate')
})

await finish()
