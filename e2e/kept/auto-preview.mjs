// A ready frontend PR is tested on its preview by itself, after Claude's first check and before your review.
import { execFileSync } from 'node:child_process'
import path from 'node:path'
import { answers, changeWorld, json, outward } from '../answers.mjs'
import { startFlow } from '../factory/scene.mjs'

const PROJECT = 'ANCR-5737'
const HEAD = 'e1'.padEnd(40, 'a')
const comment = (number) => ({ id: number * 10, author: 'github-actions[bot]', body: `https://pr-${number}.preview.anchor-hq.io\n<!-- fe-preview-comment -->`, at: new Date().toISOString() })
const CASES = [
  { id: 'TC-001', title: 'Flag CRM_PENDING_CONTACTS is on', passed: true, note: '' },
  { id: 'TC-002', title: 'Badge shows on invited contacts', passed: false, note: 'no badge' },
]
answers([
  { match: 'Pre-review of anchor-g/mono#15451', text: json('Nothing.', { findings: [] }), delayMs: 300 },
  { match: 'Dev test pull request #15451', stepMs: 200, delayMs: 20000, tools: [{ text: CASES.map((entry) => `[case:${entry.id}] ${entry.title}`).join('\n') }], text: json('One bug.', { branch: '', runUrl: '', video: '', passed: 1, failed: 1, reachable: true, cases: CASES, bugs: [{ case: 'TC-002', title: 'No badge', summary: 'Invited contacts have no badge.', area: 'frontend', sure: true, steps: [], actual: 'No badge', expected: 'A Pending badge' }], questions: [], setup: '' }) },
])

const { page, scene, see, go, goWork, api, tick, finish } = await startFlow('kept-auto-preview')
const until = async (what, check, ms = 40_000) => {
  for (const end = Date.now() + ms; Date.now() < end; await page.waitForTimeout(400)) if (await check()) return
  throw new Error(`Did not happen: ${what}`)
}
const view = () => api('/preview-test?ref=anchor-g%2Fmono%2315451')
const tests = () => outward().filter((entry) => entry.to === 'claude' && /Dev test pull request #15451/.test(entry.prompt))

await scene('The first look tests nothing that was ready already', async () => {
  await api('/hub?fresh=1')
  await api(`/automation/settings?ticket=${PROJECT}`, { auto: true }, 'PUT')
  await tick('pre-review')
  await tick('jobs')
  if (outward().some((entry) => entry.to === 'claude' && /Dev test pull request/.test(entry.prompt))) throw new Error('a test started')
})

await scene('A new ready PR waits for the first check, and its page says that the test starts by itself', async () => {
  execFileSync('git', ['-C', path.join(process.env.E2E_SANDBOX, 'origin', 'anchor-g', 'mono'), 'branch', 'ancr-5737-badge', 'master'])
  changeWorld((world) => {
    world.prs.push({ repo: 'anchor-g/mono', number: 15451, title: `F1 pending badge [${PROJECT}]`, state: 'OPEN', draft: true, base: 'master', head: 'ancr-5737-badge', sha: HEAD, checks: 'SUCCESS', comments: [comment(15451)], files: [{ path: 'packages/frontend/src/contacts/Badge.tsx', status: 'modified', patch: '@@ -1,1 +1,2 @@\n const a = 1\n+const b = 2' }] })
    world.tickets.find((ticket) => ticket.id === PROJECT).prs.push('anchor-g/mono#15451')
  })
  await api('/hub?fresh=1')
  await tick('jobs')
  if (tests().length > 0) throw new Error('the test did not wait for the first check')
  if (!(await view()).soon) throw new Error('the page does not say that the test comes')
  await go('/?pr=15451')
  await page.getByRole('region', { name: 'State of this PR' }).getByRole('button', { name: /^\d+ more/ }).click()
  await see('Starts by itself:')
})

await scene('While it runs Work asks nothing of you, and the pull requests of the project say Testing first', async () => {
  await until('the first check passed', async () => {
    await tick('pre-review')
    return (await api('/pre-review?ref=anchor-g%2Fmono%2315451')).preReview?.state === 'passed'
  })
  await tick('jobs')
  await until('the test started', async () => tests().length === 1, 15_000)
  await goWork()
  await see('Question from Claude')
  if (await page.getByRole('main').getByText('F1 pending badge').count()) throw new Error('Work asks for a PR that is being tested')
  await go(`/?item=feature:${PROJECT}`)
  await see('Testing first')
})

await scene('With a bug it says Not ready, and the PR page leads to the bug in its own tab without your approval', async () => {
  await until('the test finished', async () => (await view()).score.includes('1 bug') && !(await view()).working)
  await goWork()
  await see('Not ready: 1 bug')
  await go('/?pr=15451')
  await page.getByRole('button', { name: 'Preview test · 1 bug' }).or(page.getByRole('radio', { name: 'Preview test · 1 bug' })).or(page.getByRole('tab', { name: 'Preview test · 1 bug' })).first().waitFor()
  await page.screenshot({ path: `${process.env.E2E_SHOTS ?? '/tmp'}/tab-changes.png` })
  await page.getByRole('region', { name: 'State of this PR' }).getByRole('button', { name: 'See the bugs' }).click()
  const card = page.getByRole('region', { name: 'Preview test' })
  await see('1 of 2 pass · 1 bug', card)
  await card.getByText('Badge shows on invited contacts').first().click()
  await card.getByRole('button', { name: 'Fix it in this PR' }).waitFor()
  await tick('jobs')
  if (tests().length !== 1) throw new Error('it was tested twice')
  if (outward().some((entry) => entry.to === 'github' && /approve|merge/.test(entry.action ?? ''))) throw new Error('it approved or merged')
})

await scene('On a phone the five tabs fit or scroll by themselves, not the page', async () => {
  await page.setViewportSize({ width: 390, height: 844 })
  await go('/?pr=15451&tab=preview')
  await page.getByRole('region', { name: 'Preview test' }).waitFor()
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
  if (wide > 0) throw new Error(`the page is ${wide} px too wide`)
})

await finish()
