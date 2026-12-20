import path from 'node:path'
import { E2E_REMOTE, E2E_ROOT, type E2eReadiness, parseE2ePlan, parseE2eRun, readinessOf, type ReadinessAnswer, testidRequestText } from '../src/hub/featureE2e.ts'
import type { Job } from '../src/hub/jobs.ts'
import { withQueuedRequest } from '../src/review/queuedRequest.ts'
import type { ReviewState } from '../src/review/types.ts'
import { REMOTE_PATH } from './claude.ts'
import { hubNow } from './hub.ts'
import { allMachines, DEFAULT_MACHINE, type Machine, machineById } from './machines.ts'
import { serialized } from './serialized.ts'
import { DATA_DIR, HttpError, readJson, writeJson } from './store.ts'
import { runRemoteNode } from './vm.ts'

// In the sandbox the made-up machines clone a local copy; GitHub is never reached from there.
const remote = (): string => (process.env.PR_REVIEW_SANDBOX ? path.join(process.env.PR_REVIEW_SANDBOX, 'origin', 'anchor-g', 'playwright-e2e') : E2E_REMOTE)

const READINESS_SCRIPT = String.raw`
const fs = require('fs'), path = require('path'), os = require('os'), cp = require('child_process')
const home = os.homedir()
const out = { plugin: null, namespace: null, xvfb: false, root: false, reach: false }
try {
  const installed = JSON.parse(fs.readFileSync(path.join(home, '.claude', 'plugins', 'installed_plugins.json'), 'utf8'))
  const key = Object.keys(installed.plugins || {}).find((name) => /^(qa-)?feature-e2e@/.test(name))
  if (key) {
    out.plugin = key
    const at = ((installed.plugins[key] || [])[0] || {}).installPath
    try { out.namespace = JSON.parse(fs.readFileSync(path.join(at, '.claude-plugin', 'plugin.json'), 'utf8')).name || null } catch {}
  }
} catch {}
out.xvfb = cp.spawnSync('bash', ['-lc', 'command -v xvfb-run'], { stdio: 'ignore' }).status === 0
let folder = path.join(home, INPUT.root)
while (!fs.existsSync(folder) && folder !== path.dirname(folder)) folder = path.dirname(folder)
try { fs.accessSync(folder, fs.constants.W_OK); out.root = true } catch {}
const listed = cp.spawnSync('git', ['ls-remote', '--heads', INPUT.remote, 'main'], { encoding: 'utf8', timeout: 20000, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } })
out.reach = listed.status === 0 && /refs\/heads\/main/.test(listed.stdout || '')
process.stdout.write('\n@@RESULT@@' + JSON.stringify(out))
`

const READY_FOR_MS = 60_000
const checked = new Map<string, { at: number; readiness: E2eReadiness }>()

export const machineForE2e = async (id: string | undefined): Promise<Machine> => {
  const machine = (id ? await machineById(id) : null) ?? (await machineById(DEFAULT_MACHINE)) ?? (await allMachines())[0]
  if (!machine) throw new HttpError(409, 'No machine is set up')
  return machine
}

// Read-only: it looks at the plugin, xvfb, the worktree folder and the repository, and writes nothing.
export const e2eReadiness = async (id: string | undefined, fresh = false): Promise<E2eReadiness & { machine: string }> => {
  const machine = await machineForE2e(id)
  const known = checked.get(machine.id)
  if (known && !fresh && Date.now() - known.at < READY_FOR_MS) return { ...known.readiness, machine: machine.id }
  const answer = await runRemoteNode<ReadinessAnswer>(READINESS_SCRIPT, { root: E2E_ROOT, remote: remote() }, machine.host, 45_000).catch(() => null)
  const readiness = readinessOf(answer)
  checked.set(machine.id, { at: Date.now(), readiness })
  return { ...readiness, machine: machine.id }
}

// The ticket's own worktree, made once from origin/main of the app's own clone and used by its three jobs.
// The .env gets the saved demo vendor only when git ignores it there; nothing is printed.
const PREPARE_SCRIPT = String.raw`
const fs = require('fs'), path = require('path'), os = require('os'), cp = require('child_process')
const home = os.homedir()
const root = path.join(home, INPUT.root)
const base = path.join(root, '.base')
const dir = path.join(root, INPUT.ticket)
const env = { ...process.env, GIT_TERMINAL_PROMPT: '0' }
const git = (cwd, ...args) => cp.execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], env }).trim()
const fail = (why) => { process.stderr.write(why); process.exit(1) }
fs.mkdirSync(root, { recursive: true })
if (!fs.existsSync(path.join(base, 'HEAD')) && !fs.existsSync(path.join(base, '.git'))) cp.execFileSync('git', ['clone', '-q', '--no-checkout', INPUT.remote, base], { stdio: ['ignore', 'pipe', 'pipe'], env })
let branch = INPUT.branch
if (fs.existsSync(path.join(dir, '.git'))) {
  branch = git(dir, 'branch', '--show-current')
  if (!branch) fail('The E2E worktree ' + dir + ' is on no branch')
} else {
  git(base, 'fetch', '-q', 'origin')
  const has = cp.spawnSync('git', ['-C', base, 'show-ref', '--verify', '--quiet', 'refs/heads/' + branch], { env }).status === 0
  if (has) git(base, 'worktree', 'add', '-q', dir, branch)
  else git(base, 'worktree', 'add', '-q', '-b', branch, dir, 'origin/main')
}
const ignored = cp.spawnSync('git', ['-C', dir, 'check-ignore', '-q', '.env'], { env }).status === 0
if (!ignored) fail('.env is not ignored by git in ' + dir + ', so the app does not write the demo password there')
let envReady = false
try {
  const saved = JSON.parse(fs.readFileSync(path.join(home, '.pr-review', 'demo-accounts.json'), 'utf8'))
  const vendor = (saved.vendors || [])[0]
  if (vendor && vendor.email && vendor.password) {
    const file = path.join(dir, '.env')
    const quote = (value) => "'" + String(value).replace(/'/g, "'\\''") + "'"
    const kept = fs.existsSync(file) ? fs.readFileSync(file, 'utf8').split('\n').filter((line) => line && !/^(ANCHOR_EMAIL|ANCHOR_PASSWORD)=/.test(line)) : []
    fs.writeFileSync(file, [...kept, 'ANCHOR_EMAIL=' + quote(vendor.email), 'ANCHOR_PASSWORD=' + quote(vendor.password), ''].join('\n'), { mode: 0o600 })
    fs.chmodSync(file, 0o600)
    envReady = true
  }
} catch {}
process.stdout.write('\n@@RESULT@@' + JSON.stringify({ dir, branch, envReady }))
`

const BRANCH = /^qa\/[a-z0-9][a-z0-9-]{0,80}$/

export const prepareE2e = async (host: string, ticket: string, branch: string): Promise<{ dir: string; branch: string; envReady: boolean }> => {
  if (!BRANCH.test(branch) || !/^[A-Z][A-Z0-9]*-\d+$/.test(ticket)) throw new Error('Bad branch or ticket for the E2E worktree')
  const made = await runRemoteNode<{ dir: string; branch: string; envReady: boolean }>(PREPARE_SCRIPT, { root: E2E_ROOT, ticket, branch, remote: remote() }, host, 5 * 60_000)
  if (!REMOTE_PATH.test(made.dir) || made.dir.includes('..')) throw new Error('The E2E worktree has an unexpected path')
  return { dir: made.dir, branch: BRANCH.test(made.branch) ? made.branch : branch, envReady: made.envReady === true }
}

const READ_PLAN_SCRIPT = String.raw`
const fs = require('fs'), path = require('path')
const file = path.join(INPUT.dir, INPUT.plan)
const text = fs.existsSync(file) ? fs.readFileSync(file, 'utf8').slice(0, 400000) : null
process.stdout.write('\n@@RESULT@@' + JSON.stringify({ text }))
`

const planOf = (job: Job) => (job.kind === 'e2e-run' ? parseE2eRun(job.result)?.plan : parseE2ePlan(job.result)) ?? null

export const readE2ePlan = async (job: Job | undefined): Promise<{ text: string | null; file: string }> => {
  const file = job ? (planOf(job)?.plan ?? '') : ''
  const dir = job?.input.dir ?? ''
  if (!job || !file || !REMOTE_PATH.test(dir) || dir.includes('..')) throw new HttpError(404, 'This job has no plan file')
  const machine = await machineForE2e(job.machine)
  const { text } = await runRemoteNode<{ text: string | null }>(READ_PLAN_SCRIPT, { dir, plan: file }, machine.host)
  return { text, file }
}

const PR_KEY = /^([\w.-]+)\/([\w.-]+)#(\d+)$/
const reviewFile = (owner: string, repo: string, number: number) => path.join(DATA_DIR, `${owner}__${repo}__${number}.review.json`)

// A missing testid goes to the feature PR as a request of yours, waiting for your Send review there. The job never edits mono.
export const queueTestidRequest = async (job: Job | undefined, index: number): Promise<{ pr: string }> => {
  const ask = job ? planOf(job)?.testids[index] : undefined
  const key = ask ? PR_KEY.exec(ask.pr) : null
  if (!job || !ask || !key) throw new HttpError(404, 'No such testid request, or it names no pull request')
  const [, owner, repo, number] = key
  const headSha = hubNow()?.projects.flatMap((project) => project.prs).find((pr) => pr.repo === `${owner}/${repo}` && pr.number === Number(number))?.headSha ?? ''
  const file = reviewFile(owner, repo, Number(number))
  await serialized(file, async () => {
    const before = (await readJson(file)) as Partial<ReviewState> | null
    const state = withQueuedRequest(before, headSha, testidRequestText(ask, job.ticket), 'From the feature E2E suite', new Date().toISOString())
    await writeJson(file, { ...state, revision: (before?.revision ?? 0) + 1 })
  })
  return { pr: ask.pr }
}
