// Sandbox stand-in for `yarn lifecycle deploy` in a made-up anchor-deployment checkout: prints what lifecycle prints.
// The commits it can deploy are in <sandbox>/deploy-fake.json; a commit is waiting while production's image is older.
// A deploy writes values.yaml and pushes to the made-up origin, so the app can prove it went out. Nothing leaves the machine.
import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { log, readJson, root } from './lib.mjs'

const args = process.argv.slice(2)
const cwd = process.cwd()
if (args[0] === '--version') {
  console.log('1.22.22')
  process.exit(0)
}
if (args[0] !== 'lifecycle' || args[1] !== 'deploy') {
  console.error('sandbox yarn: only "yarn lifecycle deploy" is faked')
  process.exit(1)
}
if (!cwd.startsWith(`${root}/`)) {
  console.error('sandbox yarn: runs only inside the sandbox folder')
  process.exit(1)
}

const fake = readJson('deploy-fake.json', { commits: [], failWith: null, delayMs: 120 })
const dry = args.includes('--dryRun')
const force = args.includes('--force')
const message = args.includes('-m') ? args[args.indexOf('-m') + 1] : 'deploy anchor to production'
const git = (dir, ...words) => execFileSync('git', ['-C', dir, ...words], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
const isAncestor = (sha, of) => {
  try {
    execFileSync('git', ['-C', path.resolve(cwd, '..', 'mono'), 'merge-base', '--is-ancestor', sha, of], { stdio: 'ignore' })
    return true
  } catch {
    return false
  }
}
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const say = async (line = '') => {
  console.log(line)
  await wait(fake.delayMs ?? 120)
}
const values = (sha) => `images:\n  anchor-scout: ${sha}\n  anchor-cato: ${sha}\n  anchor-frontend-server: ${sha}\n`

console.log('yarn run v1.22.22')
console.log(`$ ./scripts/lifecycle.js ${args.slice(1).join(' ')}`)
await say('Starting deploy!\n')
// lifecycle's isGhCliReady, before it touches anything; refuseGh makes it refuse even when the dry run found gh ready.
const ghReady = () => {
  try {
    execFileSync('gh', ['auth', 'status'], { stdio: 'ignore' })
    return !fake.refuseGh
  } catch {
    return false
  }
}
if (!dry && !ghReady()) {
  console.error('GitHub CLI (`gh`) is installed but not authenticated. Deploy uses it to dispatch the mono ai-service prompt-promote workflow; without auth the prod web would roll but the prompts would never be promoted to the production label.\nFix: run `gh auth login` (needs workflow-dispatch access to anchor-g/mono), then re-run the deploy.')
  console.log('Deploy Complete!\n\nDone in 1.10s.')
  process.exit(0)
}
await say('git fetch mono...\n')
await say('git fetch...\n')
git(cwd, 'fetch', '--quiet', 'origin')
await say('git rebase...\n')
git(cwd, 'rebase', '--quiet', 'origin/production')
await say('checking deploy freeze...\n')
if (JSON.parse(readFileSync(path.join(cwd, 'deploy-settings.json'), 'utf8')).deployFreeze === true) {
  console.error('Deploy is frozen (deployFreeze=true in deploy-settings.json). Skipping deploy.\nRun `yarn lifecycle deploy-freeze-lifted` to lift the freeze first.')
  console.log('Deploy Complete!\n\nDone in 2.10s.')
  process.exit(0)
}
if (fake.failWith) {
  console.error(`Deploy Failed! Reason: ${fake.failWith}`)
  console.log('Deploy Complete!\n\nDone in 1.40s.')
  process.exit(0)
}
const image = (/\b[0-9a-f]{40}\b/.exec(readFileSync(path.join(cwd, 'values.yaml'), 'utf8')) ?? [''])[0]
const waiting = fake.commits.filter((commit) => !isAncestor(commit.sha, image)).filter((commit) => force || !commit.failedE2e)
await say(`update values.yaml from ${force ? 'values.yaml' : 'release-candidate.yaml'} in master...\n`)
if (waiting.length === 0) {
  await say('No changes to deploy. values.yaml is already up to date.\n')
  console.log('Deploy Complete!\n\nDone in 3.02s.')
  process.exit(0)
}
await say('git commit...\n')
await say('Changelog:')
await say('$ ./scripts/changelog.js production')
for (const commit of waiting) await say(`${commit.sha.slice(0, 12)} ${commit.email} ${commit.message}`)
await say('\n\n***************\n')
await say('Calculating DORA metrics...\n')
await say('=== DORA Metrics ===\nDeployment Frequency (last 30 days):\n  ✓ 21/21 working days had deployments (100%)\n\n***************\n')
if (dry) {
  await say('Dry run, stopping here...\n')
} else {
  writeFileSync(path.join(cwd, 'values.yaml'), values(waiting[0].sha))
  git(cwd, 'commit', '-qm', message, 'values.yaml')
  log({ to: 'slack', channel: 'production-updates', text: `Deployed ${waiting.length} commits` })
  await say('git push...\n')
  git(cwd, 'push', '-q', 'origin', 'production')
  await say('Dispatching ai-service prompt promote to production (actor=all)...')
  log({ to: 'gh', args: ['workflow', 'run', 'ai-service-prompts-promote.yml'] })
  await say('Prompt promote dispatched. Track it in the mono repo Actions tab.')
  await say('See the #production-status Slack channel for deployment updates')
}
console.log('Deploy Complete!\n\nDone in 4.80s.')
