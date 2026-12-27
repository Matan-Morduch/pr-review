import path from 'node:path'
import { E2E_REMOTE, E2E_REPO, E2E_ROOT, type E2eReadiness, parseE2eRun, pickE2eMachine, readinessOf, type ReadinessAnswer, testidRequestText } from '../src/hub/featureE2e.ts'
import type { Job } from '../src/hub/jobs.ts'
import { withQueuedRequest } from '../src/review/queuedRequest.ts'
import type { ReviewState } from '../src/review/types.ts'
import { REMOTE_PATH } from './claude.ts'
import { hubNow } from './hub.ts'
import { allMachines, type Machine, machineById, machineLoads, machineOfProject } from './machines.ts'
import { serialized } from './serialized.ts'
import { DATA_DIR, HttpError, readJson, writeJson } from './store.ts'
import { runRemoteNode } from './vm.ts'

// In the sandbox the made-up machines clone a local copy; GitHub is never reached from there.
const remote = (): string => (process.env.PR_REVIEW_SANDBOX ? path.join(process.env.PR_REVIEW_SANDBOX, 'origin', 'anchor-g', 'playwright-e2e') : E2E_REMOTE)
// A gh token without the workflow scope cannot push a lane file over https; an ssh key can. The sandbox has no ssh.
const sshRemote = (): string => (process.env.PR_REVIEW_SANDBOX ? '' : `git@github.com:${E2E_REPO}.git`)

const LS_REMOTE = String.raw`
const lsRemote = (url) => Boolean(url) && cp.spawnSync('git', ['ls-remote', '--heads', url, 'main'], { encoding: 'utf8', timeout: 20000, env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GIT_SSH_COMMAND: 'ssh -o BatchMode=yes -o ConnectTimeout=10' } }).stdout?.includes('refs/heads/main')
`

// No browser and no xvfb: the tests run only in CI. It needs claude, the plugin, and git and gh that can push to playwright-e2e and run its workflows.
const READINESS_SCRIPT = String.raw`
const fs = require('fs'), path = require('path'), os = require('os'), cp = require('child_process')
${LS_REMOTE}
const home = os.homedir()
const out = { claude: false, plugin: null, namespace: null, root: false, reach: false, gh: false, push: false, lanes: false }
const sh = (command) => cp.spawnSync('bash', ['-lc', 'PATH="$PATH:$FOUND_PATH"; ' + command], { encoding: 'utf8', timeout: 20000, env: { ...process.env, FOUND_PATH: process.env.PATH, GIT_TERMINAL_PROMPT: '0', GH_PROMPT_DISABLED: '1' } })
out.claude = sh('command -v claude').status === 0
try {
  const installed = JSON.parse(fs.readFileSync(path.join(home, '.claude', 'plugins', 'installed_plugins.json'), 'utf8'))
  const key = Object.keys(installed.plugins || {}).find((name) => /^(qa-)?feature-e2e@/.test(name))
  if (key) {
    out.plugin = key
    const at = ((installed.plugins[key] || [])[0] || {}).installPath
    try { out.namespace = JSON.parse(fs.readFileSync(path.join(at, '.claude-plugin', 'plugin.json'), 'utf8')).name || null } catch {}
  }
} catch {}
let folder = path.join(home, INPUT.root)
while (!fs.existsSync(folder) && folder !== path.dirname(folder)) folder = path.dirname(folder)
try { fs.accessSync(folder, fs.constants.W_OK); out.root = true } catch {}
const https = lsRemote(INPUT.remote)
const ssh = lsRemote(INPUT.sshRemote)
out.reach = https || ssh
const status = sh('gh auth status')
out.gh = status.status === 0
out.lanes = ssh || (https && /workflow/.test((status.stdout || '') + (status.stderr || '')))
if (out.gh) {
  const permissions = sh('gh api repos/' + INPUT.repo + ' --jq .permissions')
  try { out.push = permissions.status === 0 && JSON.parse(permissions.stdout).push === true } catch {}
}
process.stdout.write('\n@@RESULT@@' + JSON.stringify(out))
`

const READY_FOR_MS = 60_000
const checked = new Map<string, { at: number; readiness: E2eReadiness }>()

// Read-only: it looks at claude, the plugin, the worktree folder, the repository and what gh may do there, and writes nothing.
const readinessOn = async (machine: Machine, fresh: boolean): Promise<E2eReadiness> => {
  const known = checked.get(machine.id)
  if (known && !fresh && Date.now() - known.at < READY_FOR_MS) return known.readiness
  const answer = await runRemoteNode<ReadinessAnswer>(READINESS_SCRIPT, { root: E2E_ROOT, remote: remote(), sshRemote: sshRemote(), repo: E2E_REPO }, machine.host, 60_000).catch(() => null)
  const readiness = readinessOf(answer)
  checked.set(machine.id, { at: Date.now(), readiness })
  return readiness
}

const REPO = process.env.PR_REVIEW_DEFAULT_REPO ?? 'anchor-g/mono'

// The machine you named; else, like other jobs, the project's machine when it is ready, else the least busy ready one.
export const machineForE2e = async (id: string | undefined, ticket?: string): Promise<Machine> => {
  if (id) {
    const named = await machineById(id)
    if (!named) throw new HttpError(409, `Unknown machine ${id}`)
    return named
  }
  const machines = await allMachines()
  const project = ticket ? await machineOfProject(ticket) : machines[0]
  if (!project) throw new HttpError(409, 'No machine is set up')
  if ((await readinessOn(project, false)).ready) return project
  const ready = (await Promise.all(machines.map(async (machine) => ((await readinessOn(machine, false)).ready ? [machine.id] : [])))).flat()
  const { loads } = await machineLoads(REPO, false)
  const picked = pickE2eMachine({ project: project.id, ready, loads })
  return machines.find((machine) => machine.id === picked) ?? project
}

export const e2eReadiness = async (id: string | undefined, fresh = false, ticket?: string): Promise<E2eReadiness & { machine: string }> => {
  const machine = await machineForE2e(id, ticket)
  return { ...(await readinessOn(machine, fresh)), machine: machine.id }
}

// The ticket's own worktree, made once from origin/main of the app's own clone and used by its three jobs.
// No .env: nothing runs on the machine, and CI signs in with the repo's standing secrets.
const PREPARE_SCRIPT = String.raw`
const fs = require('fs'), path = require('path'), os = require('os'), cp = require('child_process')
${LS_REMOTE}
const home = os.homedir()
const root = path.join(home, INPUT.root)
const base = path.join(root, '.base')
const dir = path.join(root, INPUT.ticket)
const env = { ...process.env, GIT_TERMINAL_PROMPT: '0', GIT_SSH_COMMAND: 'ssh -o BatchMode=yes -o ConnectTimeout=10' }
const git = (cwd, ...args) => cp.execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], env }).trim()
const fail = (why) => { process.stderr.write(why); process.exit(1) }
fs.mkdirSync(root, { recursive: true })
const url = lsRemote(INPUT.sshRemote) ? INPUT.sshRemote : INPUT.remote
if (!fs.existsSync(path.join(base, 'HEAD')) && !fs.existsSync(path.join(base, '.git'))) cp.execFileSync('git', ['clone', '-q', '--no-checkout', url, base], { stdio: ['ignore', 'pipe', 'pipe'], env })
else git(base, 'remote', 'set-url', 'origin', url)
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
process.stdout.write('\n@@RESULT@@' + JSON.stringify({ dir, branch }))
`

const BRANCH = /^qa\/[a-z0-9][a-z0-9-]{0,80}$/

export const prepareE2e = async (host: string, ticket: string, branch: string): Promise<{ dir: string; branch: string }> => {
  if (!BRANCH.test(branch) || !/^[A-Z][A-Z0-9]*-\d+$/.test(ticket)) throw new Error('The branch or the ticket of the tests is not valid')
  const made = await runRemoteNode<{ dir: string; branch: string }>(PREPARE_SCRIPT, { root: E2E_ROOT, ticket, branch, remote: remote(), sshRemote: sshRemote() }, host, 5 * 60_000)
  if (!REMOTE_PATH.test(made.dir) || made.dir.includes('..')) throw new Error('The folder of the tests is not where the app expects it')
  return { dir: made.dir, branch: BRANCH.test(made.branch) ? made.branch : branch }
}

const READ_PLAN_SCRIPT = String.raw`
const fs = require('fs'), path = require('path')
const file = path.join(INPUT.dir, INPUT.plan)
const text = fs.existsSync(file) ? fs.readFileSync(file, 'utf8').slice(0, 400000) : null
process.stdout.write('\n@@RESULT@@' + JSON.stringify({ text }))
`

const planOf = (job: Job) => (job.kind === 'e2e-run' ? (parseE2eRun(job.result)?.plan ?? null) : null)

export const readE2ePlan = async (job: Job | undefined): Promise<{ text: string | null; file: string }> => {
  const file = job ? (planOf(job)?.plan ?? '') : ''
  const dir = job?.input.dir ?? ''
  if (!job || !file || !REMOTE_PATH.test(dir) || dir.includes('..')) throw new HttpError(404, 'These tests have no plan')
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
  if (!job || !ask || !key) throw new HttpError(404, 'This request does not exist any more, or it names no pull request')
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
