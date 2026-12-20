// Feature E2E: only your click starts it, it runs beside a dev test, its tests run only in CI, and each of its three gates is a card that waits for you.
import { readFileSync } from 'node:fs'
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

const PLAN = { plan: 'dev-test-plans/ANCR-5737-ad-hoc-returns.md', suites: [{ name: 'Return a paid invoice', cases: 9, verified: false, blocked: 0 }, { name: 'Return twice', cases: 7, verified: false, blocked: 2 }], cases: 16, fixtureGroups: 4, fullRunMinutes: 25, blocked: [{ tc: 'TC-011', why: 'no testid on the Returned pill' }], questions: ['Should a partly paid invoice be returnable?', 'Who gets the return email?'], testids: [{ element: 'Returned pill', surface: 'Invoice page', pr: 'anchor-g/mono#14737', enum: 'InvoicePageTestIds', tcs: ['TC-011', 'TC-012'] }], unverified: [], summary: 'Plan ready.' }
const RUN = { passed: 14, productBugs: 2, testFixed: 1, flaky: 1, blocked: 0, spec: 'tests/ancr-5737-ad-hoc-returns/', cases: [{ id: 'TC-001', title: 'Return a paid invoice', verdict: 'pass', note: '', media: [] }], bugs: [{ tc: 'TC-014', title: '[E2E] Return email keeps the old memo', summary: 'The email after a return shows the memo of the first invoice.', steps: [{ text: 'Return a paid invoice', media: '' }], expected: 'The memo of the returned invoice', source: 'AC 3', actual: 'The first memo', reproduced: '2/2', suspect: 'go/services/email/returned.go:40', rerun: 'npx playwright test -g "TC-014"', media: [] }, { tc: 'TC-020', title: '[E2E] Second return shows a blank page', summary: 'A blank page.', steps: [], expected: 'A message', source: 'design', actual: 'Blank', reproduced: '2/2', suspect: '', rerun: '', media: [] }], flakyCases: [{ tc: 'TC-031', title: 'Return list times out', note: '1 of 3 runs timed out' }], questions: [], ciRuns: [{ url: 'https://github.com/anchor-g/playwright-e2e/actions/runs/101', conclusion: 'failure', what: 'full run 1 of 3' }, { url: 'https://github.com/anchor-g/playwright-e2e/actions/runs/102', conclusion: 'success', what: 'full run 2 of 3' }], summary: '14 pass' }
const SHIP = { branch: 'qa/ancr-5737-ad-hoc-returns', prUrl: 'https://github.com/anchor-g/playwright-e2e/pull/77', lane: '.github/workflows/ancr-5737-ad-hoc-returns.yml', trigger: 'dispatch', runUrl: '', secrets: [], summary: 'Shipped.' }

answers([
  { match: 'Dev test project ANCR-5737 with the dev-test skill', text: json('Tested.', { passed: 3, failed: 0, cases: [], bugs: [], questions: [] }), delayMs: 25_000 },
  { match: 'feature-e2e:feature-e2e ANCR-5737 --plan-only', text: json('Plan ready.', PLAN), delayMs: 2500 },
  {
    match: 'feature-e2e:feature-e2e ANCR-5737 --from=spec',
    text: json('Run done.', RUN),
    delayMs: 1500,
    tools: [
      { text: '[step:specs] 3 spec files' },
      { name: 'Bash', input: { command: 'cd ~/pr-review-work/e2e/ANCR-5737 && npx tsc --noEmit' } },
      { name: 'Bash', input: { command: 'git push -u origin qa/ancr-5737-return-an-ad-hoc-invoice' } },
      { name: 'Bash', input: { command: 'gh run watch 101 -R anchor-g/playwright-e2e --exit-status' } },
      { text: '[step:ci] run 1 of 3: failed at TC-003 locator' },
      { name: 'Bash', input: { command: 'gh run download 101 -R anchor-g/playwright-e2e -D ~/pr-review-media/run/ci/run-1' } },
      { name: 'Bash', input: { command: 'gh workflow run ancr-5737-ad-hoc-returns.yml -R anchor-g/playwright-e2e --ref qa/ancr-5737-return-an-ad-hoc-invoice -f grep="TC-014"' } },
      { text: '[step:ci] run 2 of 3: passed' },
      { text: '[step:triage] 2 product bugs' },
    ],
  },
  { match: 'feature-e2e:feature-e2e ANCR-5737 --from=ci', text: json('Shipped.', SHIP), delayMs: 1000 },
  { match: 'Create one Linear bug ticket', text: json('Created.', { id: 'ANCR-9150', url: 'https://linear.app/sandbox/issue/ANCR-9150', existed: false }) },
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
const gateA = page.getByRole('region', { name: 'Gate A: the E2E plan' })
const gateB = page.getByRole('region', { name: 'Gate B: the E2E run' })
const shipped = page.getByRole('region', { name: 'The E2E suite' })

await scene('After the green dev test the Next card offers Build an E2E suite… as a quiet second action', async () => {
  await go(`/?item=feature:${PROJECT}`)
  const offer = next.getByRole('button', { name: 'Build an E2E suite…' })
  await offer.waitFor()
  if ((await offer.getAttribute('class'))?.includes('primary')) throw new Error('the offer is the main button')
})

await scene('Nothing starts by itself: the jobs timer and Autopilot pass, and no feature E2E job exists', async () => {
  for (const timer of ['jobs', 'standalone']) await tick(timer).catch(() => undefined)
  await page.waitForTimeout(1500)
  is(e2eJobs().length, 0, 'feature E2E jobs before any click')
  is(prompts(/feature-e2e:feature-e2e/).length, 0, 'feature E2E prompts before any click')
})

await scene('The Run… sheet has a Feature E2E suite row', async () => {
  await page.getByRole('button', { name: 'More for this item' }).click()
  await page.getByRole('button', { name: 'Run…', exact: true }).click()
  await dialog.getByText('Feature E2E suite').waitFor()
  await dialog.getByText(/asks you 3 times · ~2–4 h · runs in CI on demo/).waitFor()
  await dialog.getByRole('button', { name: 'Cancel' }).click()
})

await scene('A dev test runs; the start sheet knows the target, the PRs and a ready machine without a browser, and says the tests run only in CI', async () => {
  await api(`/jobs?ticket=${PROJECT}`, { kind: 'devtest', subject: PROJECT, input: {} })
  await page.waitForFunction(() => true)
  await next.getByRole('button', { name: 'Build an E2E suite…' }).click()
  await see(`Feature E2E suite · ${PROJECT}`, dialog)
  await see('the dev test ran on demo after the last merge', dialog)
  await see(/the project's \d+ PRs, passed by number/, dialog)
  await see(/dev-vm ready: claude, the plugin \(\/feature-e2e:feature-e2e\), its worktree folder, and gh can push to playwright-e2e and run its workflows/, dialog)
  if (await dialog.getByText(/xvfb/).count()) throw new Error('the start sheet still asks for xvfb')
  await see('The tests run only in CI on demo, never on a machine', dialog)
  await see('Both use demo; fixture data is separate', dialog)
})

await scene('Start planning: the plan runs at the same time as the dev test, in its own lane and worktree', async () => {
  await dialog.getByRole('button', { name: 'Start planning' }).click()
  await dialog.waitFor({ state: 'hidden' })
  let both = false
  for (let tries = 0; tries < 80 && !both; tries += 1) {
    const now = jobs()
    both = now.some((job) => job.kind === 'devtest' && job.state === 'running') && now.some((job) => job.kind === 'e2e-plan' && job.state === 'running')
    if (!both) await page.waitForTimeout(150)
  }
  if (!both) throw new Error('the dev test and the plan did not run at once')
  let plan = jobs().find((job) => job.kind === 'e2e-plan')
  for (let tries = 0; tries < 80 && !plan.machine; tries += 1) {
    await page.waitForTimeout(150)
    plan = jobs().find((job) => job.kind === 'e2e-plan')
  }
  is([plan.by, plan.subject, plan.machine], ['you', `e2e:${PROJECT}`, 'dev-vm'], "who started the plan, its lane and the project's ready machine")
})

await scene('Gate A: suites, the blocked testid and the questions wait for you; nothing goes on by itself', async () => {
  await gateA.waitFor({ timeout: 30_000 })
  await see('16 cases · 4 fixture groups · ~25 min a full run', gateA)
  await see('2 blocked: no testid', gateA)
  await gateA.getByRole('button', { name: 'Ask on #14737' }).waitFor()
  await see('Claude asks (2):', gateA)
  await page.waitForTimeout(1500)
  is(e2eJobs().map((job) => job.kind), ['e2e-plan'], 'jobs after the plan')
  const ran = prompts(/--plan-only/).at(-1)
  if (!ran?.e2eDir?.endsWith(`/pr-review-work/e2e/${PROJECT}`)) throw new Error(`ANCHOR_E2E_DIR was ${ran?.e2eDir}`)
  if (!/gh pr diff/.test(ran.prompt) || /made-up-password/.test(ran.prompt)) throw new Error('the plan prompt does not pass the PRs, or shows the password')
  if (!/Skip the live explore pass \(Phase 5\.5\)/.test(ran.prompt) || /xvfb/.test(ran.prompt) || !ran.prompt.includes('tests/lib/selectors/')) throw new Error('the plan prompt still explores live')
  if (!ran.args.some((arg) => arg === 'Bash(npx playwright *)')) throw new Error('the plan may run Playwright on the machine')
})

await scene('A blocked testid becomes a request on the feature PR, waiting for its Send review', async () => {
  await gateA.getByRole('button', { name: 'Ask on #14737' }).click()
  await gateA.getByRole('button', { name: 'Asked on #14737' }).waitFor()
  const review = data('anchor-g__mono__14737.review.json')
  const open = review.cycles.at(-1)
  if (open.sentAt !== null || !open.comments.some((comment) => /data-testid for "Returned pill"/.test(comment.text))) throw new Error('the request is not waiting in the open cycle')
})

await scene('One question goes to product, the other gets your answer', async () => {
  const send = gateA.locator('li', { hasText: 'Who gets the return email?' }).getByRole('button', { name: 'Send to product' })
  await send.click()
  await gateA.locator('li', { hasText: 'Who gets the return email?' }).getByRole('button', { name: 'Sent to product' }).waitFor({ timeout: 15_000 })
  const first = gateA.locator('li', { hasText: 'Should a partly paid invoice be returnable?' })
  await first.getByRole('button', { name: 'Answer…' }).click()
  await first.getByLabel('Your answer to: Should a partly paid invoice be returnable?').fill('No, refund the paid part first.')
})

await scene('Write and run the tests: the run gets your answer, runs the suite in CI from its pushed branch, and stops at gate B with the CI link', async () => {
  await gateA.getByRole('button', { name: 'Write and run the tests' }).click()
  await gateB.waitFor({ timeout: 30_000 })
  await see('E2E run: 14 pass · 2 product bugs · 1 flaky', gateB)
  await see('Ran in CI:', gateB)
  await gateB.getByRole('link', { name: 'anchor-g/playwright-e2e/actions/runs/102' }).waitFor()
  await see('2 CI runs in all', gateB)
  await see('TC-031 Return list times out', gateB)
  const ran = prompts(/--from=spec/).at(-1)
  if (!ran?.prompt.includes('No, refund the paid part first.')) throw new Error('the run did not get the answer')
  for (const part of ['git push -u origin qa/ancr-5737-', 'gh workflow run', 'gh run download', '[step:ci] run N of 3', 'DEVTEST_VENDOR_EMAIL']) if (!ran.prompt.includes(part)) throw new Error(`the run prompt lacks ${part}`)
  const run = jobs().find((job) => job.kind === 'e2e-run')
  is(run.reached?.ci, 'run 2 of 3: passed', 'the CI step the run reached')
  await page.waitForTimeout(1500)
  is(e2eJobs().map((job) => job.kind), ['e2e-plan', 'e2e-run'], 'jobs after the run')
})

await scene('Gate B: one bug is filed by the ticket job, the other dropped', async () => {
  const first = gateB.locator('li', { hasText: 'Return email keeps the old memo' })
  await first.getByRole('button', { name: 'File', exact: true }).click()
  await first.getByRole('link', { name: 'ANCR-9150' }).waitFor({ timeout: 20_000 })
  const second = gateB.locator('li', { hasText: 'Second return shows a blank page' })
  await second.getByRole('button', { name: 'Drop' }).click()
  await second.getByText('dropped').waitFor()
})

await scene('Gate C: on the already pushed branch, draft PR, CI lane and the comment are each their own choice, all on', async () => {
  await gateB.getByRole('button', { name: 'Ship…' }).click()
  await see('Ship the E2E suite', dialog)
  await see('(already pushed)', dialog)
  for (const name of ['Open a draft PR in playwright-e2e', 'Keep its CI lane', `Comment on ${PROJECT}`]) if (!(await dialog.getByRole('checkbox', { name }).isChecked())) throw new Error(`${name} is not on`)
})

await scene('Ship: the draft shows, and the comment goes to the ticket job with the PR and the filed bug', async () => {
  await dialog.getByRole('button', { name: 'Ship', exact: true }).click()
  await shipped.waitFor({ timeout: 30_000 })
  await see('E2E suite: draft PR #77 in anchor-g/playwright-e2e', shipped)
  const ran = prompts(/--from=ci/).at(-1)
  if (!/TC-014 ANCR-9150/.test(ran?.prompt ?? '') || !/Second return shows a blank page/.test(ran.prompt)) throw new Error('the ship did not get the filed and dropped bugs')
  if (!/is already pushed/.test(ran.prompt) || !ran.prompt.includes('actions/runs/102')) throw new Error('the ship does not know the branch is pushed and ran in CI')
  let comment = null
  for (let tries = 0; tries < 60 && !comment; tries += 1) {
    comment = jobs().find((job) => job.kind === 'comment')
    if (!comment) await page.waitForTimeout(250)
  }
  if (!comment || !comment.input.body.includes('https://github.com/anchor-g/playwright-e2e/pull/77') || !comment.input.body.includes('Ran in CI: https://github.com/anchor-g/playwright-e2e/actions/runs/102') || !comment.input.body.includes('ANCR-9150') || comment.by !== 'you') throw new Error(`the comment job: ${JSON.stringify(comment)}`)
})

await scene('Every feature E2E job was yours, and after it all nothing new starts', async () => {
  for (const timer of ['jobs', 'standalone']) await tick(timer).catch(() => undefined)
  await page.waitForTimeout(1500)
  is(e2eJobs().map((job) => `${job.kind} ${job.by}`), ['e2e-plan you', 'e2e-run you', 'e2e-ship you'], 'the feature E2E jobs')
})

await finish()
