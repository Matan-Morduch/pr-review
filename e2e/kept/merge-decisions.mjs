// A stopped merge asks a real question: a logic conflict comes as choices with Claude's recommendation,
// a commit hook that breaks on files from master comes as a decision the app carries out, logged in the PR's history.
import { execFileSync } from 'node:child_process'
import { mkdirSync, symlinkSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { answers, changeWorld, json } from '../answers.mjs'
import { startFlow } from '../factory/scene.mjs'

const root = process.env.E2E_SANDBOX
const origin = path.join(root, 'origin', 'anchor-g', 'mono')
const checkout = path.join(root, 'home', 'dev-vm', 'wt', '14166')
const env = { ...process.env, GIT_AUTHOR_NAME: 'Sandbox', GIT_AUTHOR_EMAIL: 'sandbox@example.com', GIT_COMMITTER_NAME: 'Sandbox', GIT_COMMITTER_EMAIL: 'sandbox@example.com' }
const git = (cwd, ...args) => execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf8', env, stdio: ['ignore', 'pipe', 'pipe'] }).trim()
const write = (file, text) => {
  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(file, text)
}

// The PR's branch changes the payment code; master turns a skills folder into a symlink, as in anchor-g/mono.
const commitOn = (branch, change, message) => {
  git(origin, 'checkout', '-q', branch)
  change()
  git(origin, 'add', '-A')
  git(origin, 'commit', '-qm', message)
}
commitOn('master', () => write(path.join(origin, '.claude/skills/audit/SKILL.md'), 'audit\n'), 'add a skill')
commitOn('pay-1', () => write(path.join(origin, 'services/pay.go'), 'package pay\n\nfunc Pay() error { return ErrMissingMethod }\n'), 'throw on a missing method')
commitOn('master', () => {
  write(path.join(origin, '.agents/skills/audit/SKILL.md'), 'audit\n')
  git(origin, 'rm', '-rq', '.claude/skills/audit')
  mkdirSync(path.join(origin, '.claude/skills'), { recursive: true })
  symlinkSync('../../.agents/skills/audit', path.join(origin, '.claude/skills/audit'))
}, 'share the skills')
git(origin, 'checkout', '-q', '--detach')
git(checkout, 'fetch', '-q', 'origin')
git(checkout, 'reset', '-q', '--hard', 'origin/pay-1')
git(checkout, 'merge', '--no-ff', '--no-commit', '-q', 'origin/master')
const prepared = { tree: git(checkout, 'write-tree'), head: git(checkout, 'rev-parse', 'HEAD'), base: git(checkout, 'rev-parse', 'MERGE_HEAD') }
git(checkout, 'merge', '--abort')

const MERGE = '^This is the merge queue of the PR review app\\. PR #14166'
const blocked = (failure, extra = {}) => ({ result: 'hook-blocked', logicChanged: false, summary: 'The conflict in services/pay.go resolved by keeping both sides; the build and the tests passed.', hook: 'commit-msg: lint-staged', failure, paths: ['.claude/skills/audit/SKILL.md'], tried: 'yarn install, then committed again', ...prepared, ...extra })
answers([
  { match: `${MERGE}.*Never skip a hook`, text: json('The hook still fails.', blocked("error: '.claude/skills/audit/SKILL.md' is beyond a symbolic link\nfatal: Unable to process path .claude/skills/audit/SKILL.md")) },
  { match: `${MERGE}.*The reviewer chose B`, text: json('Merged; the hook stops the commit.', blocked('[external-api] Swagger regen produced a 4200-line diff (threshold: 2000).')) },
  {
    match: MERGE,
    text: json('Two sides disagree.', {
      result: 'stopped',
      logicChanged: false,
      summary: 'Master falls back to the default card; this PR throws.',
      question: {
        summary: 'When a payment method is missing, keep this PR’s error or take master’s fallback to the default card?',
        conflicts: [{ file: 'services/pay.go', base: 'falls back to the vendor’s default card when the method is missing', pr: 'returns ErrMissingMethod instead' }],
        options: [
          { id: 'A', label: 'Keep this PR’s error', detail: 'Master’s fallback goes away for this path; its test changes to expect the error.' },
          { id: 'B', label: 'Take master’s fallback, keep the error for vendors without a default card', detail: 'Both behaviours stay; one new test for the vendor without a card.' },
        ],
        recommended: 'B',
        why: 'It keeps what master shipped and what the ticket asks.',
      },
    }),
  },
])

const { page, scene, see, go, api, finish } = await startFlow('kept-merge-decisions')
const REF = 'anchor-g/mono#14166'
const at = `/?pr=${encodeURIComponent(REF)}`
const card = page.locator('.pr-merge-answer')
const entry = async () => (await api('/merge-queue')).entries.find((candidate) => candidate.number === 14166)
const settled = async (test) => {
  for (let tries = 0; tries < 60; tries += 1) {
    const found = await entry()
    if (found && test(found)) return found
    await new Promise((resolve) => setTimeout(resolve, 250))
  }
  throw new Error(`the merge entry did not settle: ${JSON.stringify(await entry())}`)
}

await scene('A logic conflict: Claude asks with choices, its recommendation marked, and a box for a note', async () => {
  await api(`/merge-queue/retry?ref=${encodeURIComponent(REF)}`, { hint: '' })
  await settled((found) => found.decision?.kind === 'question')
  await go(at)
  await see('Claude needs your choice', card)
  await see('returns ErrMissingMethod instead', card)
  await card.getByRole('button', { name: /^A · Keep this PR’s error/ }).waitFor()
  await card.getByRole('button', { name: /^B · Take master’s fallback.*Claude recommends/ }).waitFor()
  if ((await card.getByPlaceholder(/keep master’s fallback and add a test/).count()) > 0) throw new Error('the unrelated example is still there')
})

await scene('Picking B sends the choice back to Claude, with the note', async () => {
  await card.getByLabel('Your note for Claude').fill('Log the fallback once.')
  await card.getByRole('button', { name: /^B · / }).click()
  const found = await settled((candidate) => candidate.decision?.kind === 'hook')
  if (!/The reviewer chose B/.test(found.hint) || !/Log the fallback once/.test(found.hint)) throw new Error(`hint: ${found.hint}`)
})

await scene('A hook failure that is one of the external-api messages: no commit past it, Claude fixes it', async () => {
  await see('The merge itself is fine', card)
  await see('documented fix', card)
  if ((await card.getByRole('button', { name: 'Commit the merge without the check' }).count()) > 0) throw new Error('offered to skip an external-api hook')
  await card.getByRole('button', { name: 'Ask Claude to fix the check' }).click()
  await settled((candidate) => candidate.decision?.kind === 'hook' && candidate.decision.offer?.commit === true)
})

await scene('The hook breaks on files that come unchanged from master: the app offers to commit the merge past it', async () => {
  await see('beyond a symbolic link', card)
  await see('come unchanged from master', card)
  await card.getByRole('button', { name: 'Commit the merge without the check' }).waitFor()
})

await scene('Commit the merge without the check: the app makes exactly that merge, pushes it, and the PR history says what was skipped', async () => {
  changeWorld((world) => {
    const pr = world.prs.find((candidate) => candidate.number === 14166)
    pr.mergeable = 'MERGEABLE'
    pr.mergeState = 'CLEAN'
  })
  await card.getByRole('button', { name: 'Commit the merge without the check' }).click()
  await card.waitFor({ state: 'hidden', timeout: 15_000 })
  const pushed = git(origin, 'rev-parse', 'pay-1')
  if (git(origin, 'rev-parse', 'pay-1^{tree}') !== prepared.tree) throw new Error('the pushed merge is not the prepared tree')
  if (git(origin, 'log', '-1', '--format=%P', pushed) !== `${prepared.head} ${prepared.base}`) throw new Error('the merge does not sit on both sides')
  if (!/without running the repository’s commit hooks/.test(git(origin, 'log', '-1', '--format=%B', pushed))) throw new Error('the commit does not say what was skipped')
  const { events } = await api(`/events?pr=${encodeURIComponent(REF.toLowerCase())}`)
  const logged = (events ?? []).find((event) => event.type === 'merge.hook-skipped')
  if (!logged || !/without the commit hooks/.test(logged.text) || !/lint-staged/.test(logged.text) || logged.by !== 'you') throw new Error(`history: ${JSON.stringify(logged ?? events?.slice(0, 3))}`)
})

await finish()
