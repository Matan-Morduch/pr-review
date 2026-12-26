// A review left uncommitted changes that only the next review can commit: Send review must go ahead, not wait for the branch for ever.
// Changes somebody else made still hold it, and the bar then says why and what to do.
import { execFileSync } from 'node:child_process'
import { utimesSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { answers, changeData, outward } from '../answers.mjs'
import { startFlow } from '../factory/scene.mjs'

const worktree = path.join(process.env.E2E_SANDBOX, 'home', 'dev-vm', 'wt', '14737')
const git = (...args) => execFileSync('git', ['-C', worktree, ...args], { encoding: 'utf8' }).trim()
const [own] = git('ls-files').split('\n')
const stranger = 'notes-by-hand.txt'
const write = (file, at) => {
  writeFileSync(path.join(worktree, file), `${git('show', `HEAD:${file}`)}\n// changed\n`)
  utimesSync(path.join(worktree, file), at, at)
}
const OWN_TEXT = 'were written by this session during an earlier review cycle'
const reviewPrompts = () => outward().filter((entry) => entry.to === 'claude' && /^Review cycle /.test(entry.prompt ?? ''))

let firstReview = null
changeData('anchor-g__mono__14737.review.json', (state) => {
  const [first] = state.cycles
  firstReview = { sentAt: first.sentAt, finishedAt: first.finishedAt }
  state.cycles.push({ ...first, number: 2, comments: [{ ...first.comments[0], id: 90, text: 'Commit the uncommitted changes and push them.', createdAt: new Date().toISOString() }], sentAt: null, finishedAt: null, summary: null, replies: [], repliesRead: undefined, held: null })
  state.nextCommentId = 91
})
// The first review of #14737 wrote this file while it ran, as the review of #15494 did, and could not commit it.
write(own, new Date((Date.parse(firstReview.sentAt) + Date.parse(firstReview.finishedAt)) / 2))
answers([{ match: '^Review cycle \\d+ .*#14737', make: 'review', text: 'Committed and pushed.', reply: 'Committed and pushed.', summary: 'Committed and pushed the earlier changes.' }])

const { page, scene, see, go, tick, finish } = await startFlow('send-own-changes')
const bar = page.getByRole('region', { name: 'State of this PR' })
const more = page.getByRole('region', { name: 'Everything else about this PR' })
const openMore = async () => {
  if (!(await more.isVisible())) await bar.getByRole('button', { name: /^\d+ more/ }).click()
}
const button = (name, where = page) => where.getByRole('button', { name, exact: true }).first()

await scene('Send review goes ahead when the only uncommitted changes are what its own earlier review left', async () => {
  await go('/?pr=14737')
  await openMore()
  await button('Send review (1)', more).click()
  await bar.getByText(/Claude is working|Replies to read|Question from Claude/).first().waitFor({ timeout: 15_000 })
  for (let tries = 0; tries < 40 && reviewPrompts().length === 0; tries += 1) await page.waitForTimeout(250)
  const [sent] = reviewPrompts()
  if (!sent) throw new Error('no review was sent to Claude')
  if (!sent.prompt.includes(OWN_TEXT)) throw new Error('the review prompt does not tell Claude the changes are its own')
  if (!sent.prompt.includes('may edit files, commit, and push to')) throw new Error('the review prompt does not say the run may commit and push')
  await bar.getByText('Waiting for the branch').waitFor({ state: 'hidden', timeout: 2000 })
})

await scene('Changes somebody else made hold the review, and the bar says why and offers Send anyway', async () => {
  await bar.getByText('Claude is working').waitFor({ state: 'hidden', timeout: 20_000 })
  await openMore()
  await more.getByText('Replies to read').first().waitFor({ timeout: 20_000 })
  await page.keyboard.press('Escape')
  await page.locator('.section-row').first().click()
  await page.locator('.diff-row.diff-add').first().hover()
  await page.keyboard.press('c')
  const box = page.locator('.inline-comments .composer')
  await box.locator('textarea').fill('Also rename it.')
  await box.getByRole('button', { name: /^Request a change/ }).click()
  // Past the few seconds of clock skew allowed after the review's answer.
  await page.waitForTimeout(6000)
  writeFileSync(path.join(worktree, stranger), 'somebody works here\n')
  git('add', stranger)
  await openMore()
  await button('Send review (1)', more).click()
  await see('Waiting for the branch', more)
  await see(/2 files have uncommitted changes/, more)
  await button('Send anyway', more).waitFor()
  await button('Send review (1)', more).waitFor({ state: 'hidden', timeout: 2000 })
  if (reviewPrompts().length !== 1) throw new Error('a held review was sent')
})

await scene('Once the other changes are gone, the server sends the held review by itself', async () => {
  git('rm', '-q', '-f', stranger)
  await tick('held-reviews')
  for (let tries = 0; tries < 40 && reviewPrompts().length < 2; tries += 1) await page.waitForTimeout(250)
  const sent = reviewPrompts()[1]
  if (!sent?.prompt.includes(OWN_TEXT)) throw new Error('the held review was not sent with its own changes named')
  await more.getByText('Waiting for the branch').first().waitFor({ state: 'hidden', timeout: 15_000 })
})
await finish()
