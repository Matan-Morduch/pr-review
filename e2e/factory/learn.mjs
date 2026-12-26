// Flow "The factory learns": clean PRs, requests that become rules, the daily fold check, and the weekly number.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { startFlow } from './scene.mjs'

const { page, scene, see, gone, go, api, tick, finish } = await startFlow('learn')
const row = (text) => page.locator('[data-row]', { hasText: text }).first()
const showAll = async () => {
  await see('New for you')
  const show = page.getByRole('button', { name: 'Show', exact: true })
  if (await show.count()) await show.click()
}
const until = async (what, check) => {
  for (let tries = 0; tries < 40; tries += 1) {
    if (await check()) return
    await page.waitForTimeout(250)
  }
  throw new Error(`${what} did not happen`)
}
const PR = encodeURIComponent('anchor-g/mono#14737')
const FRESH = encodeURIComponent('anchor-g/mono#14167')

await scene('a PR reaches Ready to review only after green checks and a pre-review', async () => {
  await go('/?at=inbox')
  await see(/checks green, pre-review passed/, row('#13839'))
  await row('#13839').getByText('Start review', { exact: true }).waitFor()
})
await scene('a fresh session reads a PR first; meanwhile it is not in the Inbox', async () => {
  await api('/automation/settings?ticket=ANCR-8725', { auto: true }, 'PUT')
  await tick('pre-review')
  assert.equal((await api(`/pre-review?ref=${FRESH}`)).preReview.state, 'running')
  await until('the row leaving', async () => !JSON.stringify(await api('/inbox')).includes('Ready to review · #14167'))
  await until('the pre-review', async () => (await api(`/pre-review?ref=${FRESH}`)).preReview.state === 'passed')
  await go('/?at=inbox')
  await see(/Claude checked it first and found 2 things/, row('Ready to review · #14167'))
  const asked = process.env.E2E_SANDBOX && readFileSync(path.join(process.env.E2E_SANDBOX, 'outward.jsonl'), 'utf8').split('\n').filter((line) => line.includes('Pre-review of anchor-g/mono#14167'))
  if (asked) {
    assert.equal(asked.length, 1)
    const { args } = JSON.parse(asked[0])
    assert.equal(args[args.indexOf('--model') + 1], 'claude-sonnet-5-5')
    assert.ok(args.includes('Bash(git push *)'), 'a pre-review may not push')
  }
})
await scene('what it found is on the PR, one click adds it to your review', async () => {
  await row('#14167').getByText('Start review', { exact: true }).click()
  await page.getByRole('region', { name: 'State of this PR' }).getByRole('button', { name: /^\d+ more/ }).click()
  const note = page.getByRole('region', { name: 'Everything else about this PR' })
  await see(/no test for a vendor without any card/, note)
  await note.getByRole('button', { name: 'Request a change' }).first().click()
  await note.getByRole('button', { name: 'Requested' }).waitFor()
  await see(/Send review \(1\)/)
})
await scene("teammates' PRs that ask for your review come with their age", async () => {
  await go('/?at=inbox')
  await showAll()
  await see('2 days ago', row('Review requested by dana-dev · #14810'))
})
await scene('steps with no logic changed are folded, the rest is open with its tag', async () => {
  await go(`/?pr=${PR}`)
  await page.getByLabel(/0 of \d+ files viewed · 0 of \d+ lines · .*180 lines folded, no logic changed/).waitFor()
  await page.getByRole('button', { name: /4 with no logic changed · 180 lines/ }).click()
  await see('Moved ReturnReason, ReturnRequest from flow.go to types.go')
  await page.locator('.tree').getByText('logic', { exact: true }).first().waitFor()
})
await scene('you asked for the same change three times: make it a rule?', async () => {
  await tick('rule-proposals')
  await go('/?at=inbox')
  await showAll()
  await see(/You asked 3 times for "Wrap errors with the invoice id" · #13838, #14734, #14737/)
})
await scene('Make it a rule opens a small PR to the review skill', async () => {
  await row('Make it a rule?').getByRole('button', { name: 'Make it a rule', exact: true }).click()
  await gone(/You asked 3 times/)
  await until('the pull request', async () => (await api('/rule-proposals')).rules[0].prUrl === 'https://github.com/anchor-g/mono/pull/14830')
  await tick('rule-proposals')
  assert.equal((await api('/rule-proposals')).rules.length, 1)
})
await scene('once a day one folded step is picked for you to check', async () => {
  await tick('fold-audit')
  await tick('fold-audit')
  await go('/?at=inbox')
  await showAll()
  await row('Check one folded step · #14737').getByText('Check', { exact: true }).click()
  await see('Is it right that no logic changed here?')
  await page.locator('.fold-file').first().waitFor()
})
let hidden = ''
await scene('It changed logic: that kind of fold stops', async () => {
  hidden = (await api('/fold-audit')).audit.kind
  await page.getByRole('button', { name: 'It changed logic' }).click()
  await see('Blocked on you · most blocking first')
  await showAll()
  await gone(/Check one folded step/)
  const { steps, stopped } = await api(`/review-steps?ref=${PR}`)
  assert.ok(stopped[hidden])
  assert.equal(steps.filter((step) => step.folded).length, 2)
})
await scene('Settings › Review says so, and turns it on again', async () => {
  await go('/?at=settings&section=review')
  await see(`Folding a ${hidden} is stopped`)
  await page.getByRole('button', { name: 'Turn on again' }).click()
  await gone(`Folding a ${hidden} is stopped`)
  assert.equal((await api(`/review-steps?ref=${PR}`)).steps.filter((step) => step.folded).length, 3)
})
await scene('It has logic takes one step out of the fold, and Claude learns it for next time', async () => {
  await go(`/?pr=${PR}`)
  const { steps } = await api(`/review-steps?ref=${PR}`)
  const left = steps.filter((step) => step.folded).length
  const head = page.locator('.folded-head')
  await head.waitFor()
  if ((await head.getAttribute('aria-expanded')) !== 'true') await head.click()
  await page.locator('.folded-steps li button').first().click()
  await page.getByRole('button', { name: 'It has logic' }).click()
  await see(new RegExp(`${left - 1} with no logic changed`))
  assert.match((await api('/skill')).text, /Tags the reviewer corrected/)
})
await scene('This week: how much you read by tag, next to bugs found later and the fold checks', async () => {
  await go('/?at=activity&view=week')
  await see('You read 34% of changed lines')
  await see('Down from 61% 4 weeks ago')
  for (const [tag, share] of [['logic', 92], ['plumbing', 40], ['mechanical', 3]]) await see(`you read ${share}%`, page.locator('.sf-row', { hasText: new RegExp(`^.?${tag}`) }).first())
  await see('ANCR-9140, in a plumbing step')
  await see('1 of 7', page.locator('.sf-row', { hasText: 'Fold checks' }))
  const numbers = await api('/review-numbers')
  assert.equal(numbers.lastWeeks.length, 4)
  assert.deepEqual([numbers.thisWeek.percent, numbers.foldAudit.checked, numbers.foldAudit.hiddenLogic], [34, 7, 1])
})
await finish()
