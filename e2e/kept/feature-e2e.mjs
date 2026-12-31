// Feature E2E: only your click starts it, Run starts at once with what the app knows, it runs beside a dev test and only in CI,
// and it stops at the results and before shipping. A small sheet asks only for what the app cannot fill in.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { answers, changeData, changeWorld, json, outward } from '../answers.mjs'
import { startFlow } from '../factory/scene.mjs'

const PROJECT = 'ANCR-5737'
const box = process.env.E2E_SANDBOX
const data = (name) => JSON.parse(readFileSync(path.join(box, 'data', name), 'utf8'))
const jobs = () => data('jobs.json').jobs
const e2eJobs = () => jobs().filter((job) => job.kind.startsWith('e2e-'))
const is = (found, wanted, what) => {
  if (JSON.stringify(found) !== JSON.stringify(wanted)) throw new Error(`${what}: expected ${JSON.stringify(wanted)}, found ${JSON.stringify(found)}`)
}
const prompts = (pattern) => outward().filter((entry) => entry.to === 'claude' && pattern.test(entry.prompt))

const PLAN = { plan: 'dev-test-plans/ANCR-5737-ad-hoc-returns.md', suites: [{ name: 'Return a paid invoice', cases: 9, verified: false, blocked: 0 }, { name: 'Return twice', cases: 7, verified: false, blocked: 2 }], cases: 16, fixtureGroups: 4, fullRunMinutes: 25, blocked: [{ tc: 'TC-011', why: 'no testid on the Returned pill' }], testids: [{ element: 'Returned pill', surface: 'Invoice page', pr: 'anchor-g/mono#14737', enum: 'InvoicePageTestIds', tcs: ['TC-011', 'TC-012'] }], unverified: [], summary: 'Plan ready.' }
const RUN = { ...PLAN, passed: 14, productBugs: 3, testFixed: 1, flaky: 1, blocked: 0, spec: 'tests/ancr-5737-ad-hoc-returns/', prUrl: 'https://github.com/anchor-g/playwright-e2e/pull/77', cases: [{ id: 'TC-001', title: 'Return a paid invoice', verdict: 'pass', note: '', media: [] }, { id: 'TC-011', title: 'The Returned pill shows', verdict: 'blocked', note: 'no testid on the Returned pill', media: [] }], bugs: [{ tc: 'TC-014', title: '[E2E] Return email keeps the old memo', summary: 'The email after a return shows the memo of the first invoice.', steps: [{ text: 'Return a paid invoice', media: '' }], expected: 'The memo of the returned invoice', source: 'AC 3', actual: 'The first memo', reproduced: '2/2', suspect: 'go/services/email/returned.go:40', rerun: 'npx playwright test -g "TC-014"', media: [] }, { tc: 'TC-020', title: '[E2E] Second return shows a blank page', summary: 'A blank page.', steps: [], expected: 'A message', source: 'design', actual: 'Blank', reproduced: '2/2', suspect: '', rerun: '', media: [] }, { tc: 'TC-025', title: '[E2E] Refund total is off by a cent', summary: 'The refund total is one cent short.', steps: [], expected: '10.00', source: 'AC 5', actual: '9.99', reproduced: '2/2', suspect: '', rerun: '', media: [] }], flakyCases: [{ tc: 'TC-031', title: 'Return list times out', note: '1 of 3 runs timed out' }], questions: ['Should a partly paid invoice be returnable?', 'Who gets the return email?', 'No design handoff on ANCR-5737 or its parent: is there one?'], ciRuns: [{ url: 'https://github.com/anchor-g/playwright-e2e/actions/runs/101', conclusion: 'failure', what: 'full run 1 of 3' }, { url: 'https://github.com/anchor-g/playwright-e2e/actions/runs/102', conclusion: 'success', what: 'full run 2 of 3' }], summary: '14 pass' }
const AGAIN = { ...RUN, passed: 15, questions: [], ciRuns: [{ url: 'https://github.com/anchor-g/playwright-e2e/actions/runs/103', conclusion: 'success', what: 'full run 1 of 3' }], summary: '15 pass' }
const SHIP = { branch: 'qa/ancr-5737-ad-hoc-returns', prUrl: 'https://github.com/anchor-g/playwright-e2e/pull/77', lane: '.github/workflows/ancr-5737-ad-hoc-returns.yml', trigger: 'dispatch', runUrl: '', secrets: [], summary: 'Shipped.' }
const TOOLS = [
  { text: '[step:plan] 16 cases in 2 suites' },
  { text: '[step:specs] 3 spec files' },
  { name: 'Bash', input: { command: 'cd ~/pr-review-work/e2e/ANCR-5737 && npx tsc --noEmit' } },
  { name: 'Bash', input: { command: 'git push -u origin qa/ancr-5737-return-an-ad-hoc-invoice' } },
  { name: 'Bash', input: { command: 'gh run watch 101 -R anchor-g/playwright-e2e --exit-status' } },
  { name: 'Bash', input: { command: 'gh pr create --draft -R anchor-g/playwright-e2e --base main --title x --body-file /tmp/x.md' } },
  { text: '[step:pr] #77' },
  { text: '[step:ci] run 1 of 3: failed at TC-003 locator' },
  { name: 'Bash', input: { command: 'gh run download 101 -R anchor-g/playwright-e2e -D ~/pr-review-media/run/ci/run-1' } },
  { name: 'Bash', input: { command: 'gh workflow run ancr-5737-ad-hoc-returns.yml -R anchor-g/playwright-e2e --ref qa/ancr-5737-return-an-ad-hoc-invoice -f grep="TC-014"' } },
  { text: '[step:ci] run 2 of 3: passed' },
  { text: '[step:triage] 2 product bugs' },
]

answers([
  { match: 'Dev test project ANCR-5737 with the dev-test skill', text: json('Tested.', { passed: 3, failed: 0, cases: [], bugs: [], questions: [] }), delayMs: 25_000 },
  { match: 'feature-e2e:feature-e2e ANCR-5737\n.*This is a run again', text: json('Run done.', AGAIN), delayMs: 1500 },
  { match: 'feature-e2e:feature-e2e ANCR-5737\n.*Gate A is waived', text: json('Run done.', RUN), delayMs: 10_000, tools: TOOLS },
  { match: 'feature-e2e:feature-e2e ANCR-5737 --from=ci', text: json('Shipped.', SHIP), delayMs: 1000 },
  { match: 'Create one Linear bug ticket.*Title: \\[E2E\\] Refund total', fail: true, delayMs: 1500, text: 'Linear refused the upload of tc-025.png' },
  { match: 'Create one Linear bug ticket.*Title: \\[E2E\\] Second return', delayMs: 2500, text: json('Created.', { id: 'ANCR-9151', url: 'https://linear.app/sandbox/issue/ANCR-9151', existed: false }) },
  { match: 'Create one Linear bug ticket', delayMs: 2500, text: json('Created.', { id: 'ANCR-9150', url: 'https://linear.app/sandbox/issue/ANCR-9150', existed: false }) },
  { match: '^Fix backend bug ANCR-9150 ', delayMs: 2500, text: json('Fixed.', { prUrl: 'https://github.com/anchor-g/mono/pull/14795', branch: 'fix-return-memo', worktree: '', summary: 'The email reads the memo of the returned invoice.', example: '', tested: 'go test ./services/email/...' }) },
  { match: '^Fix backend bug ANCR-9151 ', delayMs: 2500, text: json('Fixed.', { prUrl: 'https://github.com/anchor-g/mono/pull/14796', branch: 'fix-second-return', worktree: '', summary: 'The second return shows its message.', example: '', tested: 'go test ./services/returns/...' }) },
  { match: 'Add one comment to the Linear ticket ANCR-5737', text: json('Commented.', { done: true, url: '', detail: 'Commented.' }) },
  { match: 'Post these questions for product', text: json('Posted.', { sent: [{ question: 'Who gets the return email?', link: 'https://sandbox.slack.com/archives/C1/p1700000000000900' }] }) },
])

// Every PR merged an hour ago, and a dev test of the whole feature passed on demo since.
changeWorld((world) => {
  for (const pr of world.prs) if (pr.state === 'OPEN' && (pr.number === 14790 || (pr.number >= 14736 && pr.number <= 14741))) Object.assign(pr, { state: 'MERGED', mergedAt: new Date(Date.now() - 3_600_000).toISOString(), updatedAt: new Date().toISOString() })
})
changeData('jobs.json', (stored) => {
  stored.jobs = stored.jobs.map((job) => (job.kind === 'devtest' ? { ...job, seen: false, createdAt: new Date(Date.now() - 40 * 60_000).toISOString(), startedAt: new Date(Date.now() - 40 * 60_000).toISOString(), finishedAt: new Date(Date.now() - 20 * 60_000).toISOString(), result: { ...job.result, passed: 24, failed: 0, bugs: [], questions: [] } } : job))
})

const { page, scene, see, go, api, tick, finish } = await startFlow('kept-feature-e2e')
await api('/hub?fresh=1')
const next = page.locator('.sf-next')
const dialog = page.getByRole('dialog')
const working = page.getByRole('region', { name: 'End-to-end tests of the feature' })
const results = page.getByRole('region', { name: 'The results of the end-to-end tests' })
const shipped = page.getByRole('region', { name: 'The end-to-end tests' })
const openRunSheet = async () => {
  await page.getByRole('button', { name: 'More for this item' }).click()
  await page.getByRole('button', { name: 'Run…', exact: true }).click()
  await dialog.getByText('End-to-end tests of the feature').waitFor()
}
const runRow = () => dialog.locator('li', { hasText: 'End-to-end tests of the feature' })

await scene('After the green dev test the Next card offers Build an E2E suite as a quiet second action', async () => {
  await go(`/?item=feature:${PROJECT}`)
  const offer = next.getByRole('button', { name: 'Write end-to-end tests', exact: true })
  await offer.waitFor()
  if ((await offer.getAttribute('class'))?.includes('primary')) throw new Error('the offer is the main button')
})

await scene('Nothing starts by itself: the jobs timer and Autopilot pass, and no feature E2E job exists', async () => {
  for (const timer of ['jobs', 'standalone']) await tick(timer).catch(() => undefined)
  await page.waitForTimeout(1500)
  is(e2eJobs().length, 0, 'feature E2E jobs before any click')
  is(prompts(/feature-e2e:feature-e2e/).length, 0, 'feature E2E prompts before any click')
})

await scene('The Run… sheet has a Feature E2E suite row with a plain Run button', async () => {
  await openRunSheet()
  await dialog.getByText('tests that stay in playwright-e2e · opens a draft PR with all of them · runs them in CI on demo · stops at the results · about 2 to 4 hours').waitFor()
  await runRow().getByRole('button', { name: 'Run', exact: true }).waitFor()
  if (await dialog.getByText(/asks you 3 times/).count()) throw new Error('the row still says it asks 3 times')
  await dialog.getByRole('button', { name: 'Cancel' }).click()
})

await scene('Where the app does not know the feature is on demo, Run asks only for the address, and starts nothing', async () => {
  await go('/?item=feature:ANCR-8725')
  await openRunSheet()
  await runRow().getByRole('button', { name: 'Run', exact: true }).click()
  await see('End-to-end tests of the feature · ANCR-8725', dialog)
  await see('Address of the app under test', dialog)
  await see('not every PR is merged', dialog)
  if (await dialog.getByText(/Design handoff|Plan only|Through triage|Machine/).count()) throw new Error('the small sheet asks for more than the address')
  if (!(await dialog.getByRole('button', { name: 'Run', exact: true }).isDisabled())) throw new Error('Run is on without an address')
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await dialog.waitFor({ state: 'hidden' })
  is(e2eJobs().length, 0, 'feature E2E jobs after the small sheet was cancelled')
})

await scene('Build an E2E suite starts at once with demo, the PRs and the ready machine filled in, and a dev test runs beside it', async () => {
  await go(`/?item=feature:${PROJECT}`)
  await next.getByRole('button', { name: 'Write end-to-end tests', exact: true }).click()
  await working.waitFor({ timeout: 20_000 })
  await api(`/jobs?ticket=${PROJECT}`, { kind: 'devtest', subject: PROJECT, input: {} })
  if (await dialog.count()) throw new Error('a sheet opened although the app knew everything')
  await see('End-to-end tests: plan, write and run in CI', working)
  await see('Then it stops at the results', working)
  await working.getByRole('link', { name: 'Draft PR #77' }).waitFor({ timeout: 20_000 })
  let both = false
  for (let tries = 0; tries < 80 && !both; tries += 1) {
    const now = jobs()
    both = now.some((job) => job.kind === 'devtest' && job.state === 'running') && now.some((job) => job.kind === 'e2e-run' && job.state === 'running')
    if (!both) await page.waitForTimeout(150)
  }
  if (!both) throw new Error(`the dev test and the suite did not run at once: ${JSON.stringify(jobs().filter((job) => ['devtest', 'e2e-run'].includes(job.kind)).map((job) => [job.kind, job.state, job.startedAt, job.finishedAt, job.answer?.slice(0, 200)]))}`)
  let run = jobs().find((job) => job.kind === 'e2e-run')
  for (let tries = 0; tries < 80 && !run.machine; tries += 1) {
    await page.waitForTimeout(150)
    run = jobs().find((job) => job.kind === 'e2e-run')
  }
  is([run.by, run.subject, run.machine, run.input.target, run.input.why, run.input.design], ['you', `e2e:${PROJECT}`, 'dev-vm', 'https://demo.anchor-hq.io', 'the test on demo ran after the last merge', undefined], "who started it, its lane, the project's ready machine, the target and no design")
  if (!/^anchor-g\/mono#\d+( anchor-g\/mono#\d+)+$/.test(run.input.prs)) throw new Error(`the PRs: ${run.input.prs}`)
})

await scene('The results: CI link, counts, the plan and the questions, with no stop at a plan in between', async () => {
  await results.waitFor({ timeout: 30_000 })
  await see('End-to-end tests: 14 passed · 3 product bugs · 1 sometimes failed', results)
  await see('Ran in CI (on GitHub, not on a computer of yours):', results)
  is(await results.getByRole('link', { name: 'Draft PR #77' }).getAttribute('href'), 'https://github.com/anchor-g/playwright-e2e/pull/77', 'the draft of the run')
  await results.getByText('2 test cases').click()
  await see('TC-011 The Returned pill shows', results)
  await see('1 passed · 1 not run', results)
  await page.screenshot({ path: `${process.env.E2E_SHOTS ?? '/tmp'}/card-cases.png`, fullPage: true })
  await results.getByRole('link', { name: 'anchor-g/playwright-e2e/actions/runs/102' }).waitFor()
  await see('2 CI runs in all', results)
  await see('TC-031 Return list times out', results)
  await see('Claude asks (3):', results)
  await see('No design handoff on ANCR-5737 or its parent: is there one?', results)
  await results.getByRole('button', { name: 'Ask on #14737' }).waitFor()
  await results.getByRole('button', { name: 'Open plan' }).waitFor()
  if (await results.getByRole('button', { name: 'Run again with my answers' }).count()) throw new Error('Run again shows before any answer')
  await page.waitForTimeout(1500)
  is(e2eJobs().map((job) => job.kind), ['e2e-run'], 'jobs after the run')
  const ran = prompts(/Gate A is waived/).at(-1)
  if (!ran?.e2eDir?.endsWith(`/pr-review-work/e2e/${PROJECT}`)) throw new Error(`ANCHOR_E2E_DIR was ${ran?.e2eDir}`)
  if (!/gh pr diff/.test(ran.prompt) || /made-up-password/.test(ran.prompt)) throw new Error('the prompt does not pass the PRs, or shows the password')
  if (!/Skip the live explore pass \(Phase 5\.5\)/.test(ran.prompt) || /xvfb/.test(ran.prompt) || !ran.prompt.includes('tests/lib/selectors/')) throw new Error('the prompt still explores live')
  if (!/Design handoff: the app has no saved copy of one/.test(ran.prompt)) throw new Error('the prompt passes a design')
  for (const part of ['git push -u origin qa/ancr-5737-', 'gh workflow run', 'gh run download', '[step:ci] run N of 3', 'DEVTEST_VENDOR_EMAIL']) if (!ran.prompt.includes(part)) throw new Error(`the run prompt lacks ${part}`)
  if (!ran.args.some((arg) => arg === 'Bash(npx playwright *)')) throw new Error('the run may run Playwright on the machine')
  is(jobs().find((job) => job.kind === 'e2e-run').reached?.ci, 'run 2 of 3: passed', 'the CI step the run reached')
})

await scene('Open plan shows the plan file from the machine', async () => {
  const dir = jobs().find((job) => job.kind === 'e2e-run').input.dir
  mkdirSync(path.join(dir, 'dev-test-plans'), { recursive: true })
  writeFileSync(path.join(dir, PLAN.plan), '# ANCR-5737 Return an ad-hoc invoice: E2E plan\n\n## Suites\n\n- Return a paid invoice (9 cases)\n- Return twice (7 cases, 2 blocked: no testid)\n\n## Selectors (from code, verified on the first CI run)\n')
  await results.getByRole('button', { name: 'Open plan' }).click()
  await see('dev-test-plans/ANCR-5737-ad-hoc-returns.md', dialog)
  await see('Selectors (from code, verified on the first CI run)', dialog)
  await dialog.getByRole('button', { name: 'Done' }).click()
})

await scene('A blocked testid becomes a request on the feature PR, waiting for its Send review', async () => {
  await results.getByRole('button', { name: 'Ask on #14737' }).click()
  await results.getByRole('button', { name: 'Asked on #14737' }).waitFor()
  const review = data('anchor-g__mono__14737.review.json')
  const open = review.cycles.at(-1)
  if (open.sentAt !== null || !open.comments.some((comment) => /data-testid for "Returned pill"/.test(comment.text))) throw new Error('the request is not waiting in the open cycle')
})

await scene('You answer the questions yourself: typing is the answer, it shows as answered, and Run again with my answers shows', async () => {
  is(await results.getByRole('button', { name: /to product/ }).count(), 0, 'Send to product buttons')
  await see('Claude asks (3):', results)
  const first = results.locator('li', { hasText: 'Should a partly paid invoice be returnable?' })
  await first.getByRole('button', { name: 'Answer…' }).click()
  await first.getByLabel('Your answer to: Should a partly paid invoice be returnable?').fill('No, refund the paid part first.')
  await first.getByText('Answered', { exact: true }).waitFor()
  await see('Claude asks (3 · 1 answered):', results)
  await results.getByRole('button', { name: 'Run again with my answers' }).waitFor()
  await page.reload()
  await results.locator('li', { hasText: 'Should a partly paid invoice be returnable?' }).getByText('Answered', { exact: true }).waitFor({ timeout: 15_000 })
  is(await results.getByLabel('Your answer to: Should a partly paid invoice be returnable?').inputValue(), 'No, refund the paid part first.', 'the answer after a reload')
  await page.waitForTimeout(1500)
  is(e2eJobs().map((job) => job.kind), ['e2e-run'], 'an answer starts nothing by itself')
})

await scene('Run again with my answers: a new run from the last one, with your answer, on the same branch and machine', async () => {
  await results.getByRole('button', { name: 'Run again with my answers' }).click()
  await results.getByText('End-to-end tests: 15 passed · 3 product bugs · 1 sometimes failed').waitFor({ timeout: 30_000 })
  const [first, again] = e2eJobs()
  is([again.kind, again.by, again.input.from, again.input.branch, again.machine], ['e2e-run', 'you', first.id, first.input.branch, first.machine], 'the run again')
  const ran = prompts(/This is a run again/).at(-1)
  if (!ran?.prompt.includes('No, refund the paid part first.')) throw new Error('the run again did not get the answer')
})

const ticketJobs = (title) => jobs().filter((job) => job.kind === 'ticket' && title.startsWith(job.subject))
const fixJobs = (id) => jobs().filter((job) => job.kind === 'fix' && job.subject === id)

await scene('Gate B says in plain words what File, Fix it, Stop here and Finish do', async () => {
  await see('Create the ticket makes a bug ticket in Linear. Fix it does that too, and Claude opens a draft PR with the fix.', results)
  const hint = (name) => results.getByRole('button', { name }).getAttribute('title')
  is(await hint('Stop here'), 'Nothing else happens. The tests stay in draft PR #77, and you can go on later.', 'what Stop here says')
  if (!/The last step: a CI file to run the tests again later, and a comment on .* It does not fix bugs\./.test(await hint('Finish…'))) throw new Error('Finish does not say what it does')
  await see('A test of a bug fails until its fix is on demo.', results)
})

await scene('File shows filing… at once, then the ticket link; Fix it on the filed bug starts its fix and shows its PR', async () => {
  const first = results.locator('li', { hasText: 'Return email keeps the old memo' })
  await first.getByRole('button', { name: 'Create the ticket', exact: true }).click()
  await first.getByText('creating the ticket…').waitFor({ timeout: 2000 })
  await first.getByRole('link', { name: 'ANCR-9150' }).waitFor({ timeout: 20_000 })
  is(ticketJobs('[E2E] Return email keeps the old memo').map((job) => [job.by, job.input.then]), [['you', undefined]], 'one ticket job, without a fix after it')
  await page.waitForTimeout(1500)
  is(fixJobs('ANCR-9150').length, 0, 'fix jobs before Fix it')
  await first.getByRole('button', { name: 'Fix it', exact: true }).click()
  await first.getByText(/starting the fix…|fixing…/).waitFor({ timeout: 2000 })
  await first.getByRole('link', { name: 'fix PR #14795' }).waitFor({ timeout: 20_000 })
  is(fixJobs('ANCR-9150').map((job) => [job.by, job.input.bug]), [['you', 'ANCR-9150']], 'the fix job of Fix it')
  is(ticketJobs('[E2E] Return email keeps the old memo').length, 1, 'ticket jobs after Fix it')
})

await scene('Fix it on a bug not filed yet: one ticket job, then the Ticket + fix chain starts the fix, and the row follows it', async () => {
  const second = results.locator('li', { hasText: 'Second return shows a blank page' })
  await second.getByRole('button', { name: 'Fix it', exact: true }).click()
  await second.getByText('creating the ticket, then fixing…').waitFor({ timeout: 2000 })
  await second.getByRole('link', { name: 'ANCR-9151' }).waitFor({ timeout: 20_000 })
  await second.getByRole('link', { name: 'fix PR #14796' }).waitFor({ timeout: 30_000 })
  is(ticketJobs('[E2E] Second return shows a blank page').map((job) => [job.by, job.input.then]), [['you', 'fix']], 'one ticket job, with the fix after it')
  is(fixJobs('ANCR-9151').map((job) => job.input.bug), ['ANCR-9151'], 'the fix the chain started')
})

await scene('A refused request and a failed ticket job each show on the row, with File again', async () => {
  const third = results.locator('li', { hasText: 'Refund total is off by a cent' })
  await page.route('**/api/jobs?ticket=*', (route) => (route.request().method() === 'POST' ? route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: 'The job list could not be saved' }) }) : route.fallback()))
  await third.getByRole('button', { name: 'Create the ticket', exact: true }).click()
  await third.getByRole('alert').getByText('The job list could not be saved').waitFor()
  await third.getByRole('button', { name: 'Create the ticket again', exact: true }).waitFor()
  is(ticketJobs('[E2E] Refund total is off by a cent').length, 0, 'ticket jobs after the refused request')
  await page.unroute('**/api/jobs?ticket=*')
  await third.getByRole('button', { name: 'Create the ticket again', exact: true }).click()
  await third.getByText('creating the ticket…').waitFor({ timeout: 2000 })
  await third.getByRole('alert').getByText(/failed: .*Linear refused the upload/).waitFor({ timeout: 20_000 })
  await third.getByRole('button', { name: 'Create the ticket again', exact: true }).waitFor()
  await third.getByRole('button', { name: 'Drop' }).click()
  await third.getByText('dropped', { exact: true }).waitFor()
})

await scene('Once the fixes are merged the card says what is left: demo, the check there, done', async () => {
  const rollout = (number, state) => ({ id: `anchor-g/mono#${number}`, ticket: PROJECT, repo: 'anchor-g/mono', number, title: 'fix', bugTickets: [], mergeSha: 'a', mergedAt: new Date().toISOString(), state, note: '', checks: 0, blockedChecks: 0, lastCheckAt: null, nextCheckAt: new Date().toISOString(), dismissed: false })
  let rollouts = []
  await page.route('**/api/automation?ticket=*', async (route) => {
    const response = await route.fetch()
    const body = await response.json()
    await route.fulfill({ response, json: { ...body, rollouts: [...body.rollouts, ...rollouts] } })
  })
  await page.reload()
  await see('End-to-end tests: 15 passed · 2 bugs being fixed · 1 sometimes failed', results)
  rollouts = [rollout(14795, 'waiting'), rollout(14796, 'on-demo')]
  await page.reload()
  const first = results.locator('li', { hasText: 'Return email keeps the old memo' })
  await see('fix merged', first)
  await see('Not on demo yet. It is done once the fix is checked there.', first)
  await see('The fix is on demo, not checked there yet.', results.locator('li', { hasText: 'Second return shows a blank page' }))
  await see('2 fixes to check on demo', results)
  is(await results.getByText('Create the ticket makes a bug ticket').count(), 0, 'the help on buttons that are not there')
  await results.scrollIntoViewIfNeeded()
  await page.screenshot({ path: `${process.env.E2E_SHOTS ?? '/tmp'}/card-merged.png` })
  await page.unroute('**/api/automation?ticket=*')
  await page.reload()
  await results.waitFor()
})

await scene('Every bug is decided: Stop here makes the results one line, with Show and Finish…', async () => {
  is(await results.getByRole('button', { name: 'Show', exact: true }).count(), 0, 'one line while a mark is not asked for')
  await results.getByRole('button', { name: 'Stop here', exact: true }).click()
  await results.getByRole('button', { name: 'Show', exact: true }).waitFor({ timeout: 10_000 })
  is(await results.getByRole('list').count(), 0, 'lists in the one line')
  await results.getByRole('button', { name: 'Finish…' }).waitFor()
  await results.getByRole('button', { name: 'Show', exact: true }).click()
  await see('Ran in CI (on GitHub, not on a computer of yours):', results)
  await page.reload()
  await results.getByRole('button', { name: 'Hide', exact: true }).click()
  await results.getByRole('button', { name: 'Show', exact: true }).waitFor()
})

await scene('Gate C: the draft PR is open already, so only the CI file and the comment are left to choose, both on', async () => {
  await results.getByRole('button', { name: 'Finish…' }).click()
  await see('Finish the tests', dialog)
  await see('draft PR #77 has all of them', dialog)
  is(await dialog.getByRole('checkbox', { name: /Open a draft PR/ }).count(), 0, 'a choice to open a second draft')
  await see('(already pushed)', dialog)
  for (const name of ['Keep a way to run these tests again later', `Comment on ${PROJECT}`]) if (!(await dialog.getByRole('checkbox', { name }).isChecked())) throw new Error(`${name} is not on`)
  await page.screenshot({ path: `${process.env.E2E_SHOTS ?? '/tmp'}/finish-sheet.png` })
})

await scene('Ship: the draft shows, and the comment goes to the ticket job with the PR and the filed bug', async () => {
  await dialog.getByRole('button', { name: 'Finish', exact: true }).click()
  await shipped.waitFor({ timeout: 30_000 })
  await see('End-to-end tests: draft PR #77 in anchor-g/playwright-e2e', shipped)
  const ran = prompts(/--from=ci/).at(-1)
  if (!/TC-014 ANCR-9150/.test(ran?.prompt ?? '') || !/TC-020 ANCR-9151/.test(ran.prompt) || !/Refund total is off by a cent/.test(ran.prompt)) throw new Error('the ship did not get the filed and dropped bugs')
  if (/gh pr create/.test(ran.prompt) || !/already open: https:\/\/github.com\/anchor-g\/playwright-e2e\/pull\/77/.test(ran.prompt)) throw new Error('the last step would open a second draft')
  if (!/is already pushed/.test(ran.prompt) || !ran.prompt.includes('actions/runs/103')) throw new Error('the ship does not know the branch is pushed and ran in CI')
  let comment = null
  for (let tries = 0; tries < 60 && !comment; tries += 1) {
    comment = jobs().find((job) => job.kind === 'comment')
    if (!comment) await page.waitForTimeout(250)
  }
  if (!comment || !comment.input.body.includes('https://github.com/anchor-g/playwright-e2e/pull/77') || !comment.input.body.includes('Ran in CI: https://github.com/anchor-g/playwright-e2e/actions/runs/103') || !comment.input.body.includes('ANCR-9150') || comment.by !== 'you') throw new Error(`the comment job: ${JSON.stringify(comment)}`)
})

await scene('Every feature E2E job was yours, and after it all nothing new starts', async () => {
  for (const timer of ['jobs', 'standalone']) await tick(timer).catch(() => undefined)
  await page.waitForTimeout(1500)
  is(e2eJobs().map((job) => `${job.kind} ${job.by}`), ['e2e-run you', 'e2e-run you', 'e2e-ship you'], 'the feature E2E jobs')
})

await finish()
