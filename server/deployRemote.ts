import { spawnSsh } from './sshGate.ts'
import { hostLabel, sshArgs } from './vm.ts'
import type { Check } from '../src/deploy/deployState.ts'

export interface DeployInput {
  dir: string
  mode: 'dry' | 'deploy'
  message: string
  force: boolean
  // Commits to look for in production: what the machine proves is the only "in production" the app claims.
  check: string[]
  // login-zsh: PATH, GH_TOKEN and SLACK_REPORTER_TOKEN as the owner's terminal has them; none: the sandbox and the tests.
  shell: 'login-zsh' | 'none'
}

// Whether a real deploy would get past lifecycle's own checks (SLACK_REPORTER_TOKEN, then gh), asked with the env it would get.
export interface Readiness {
  ok: boolean
  reason: string | null
}

export interface CheckoutState {
  branch: string | null
  changed: string[] | null
  head: string | null
  upstream: string | null
}

export interface RemoteAnswer {
  refused?: string
  freeze?: boolean | null
  exitCode?: number | null
  before?: CheckoutState
  // origin/production right after the fetch: a deploy that pushed moves it.
  fetched?: string | null
  after?: CheckoutState
  checks?: Record<string, Check>
  ready?: Readiness
}

// What both scripts on the deploy machine need: git, the login shell's env and whether lifecycle's own checks would pass.
export const DEPLOY_HELPERS = String.raw`
const fs = require('fs'), path = require('path'), os = require('os')
const { execFileSync, spawn } = require('child_process')
const dir = INPUT.dir
process.stdout.on('error', () => {})
const say = (line) => process.stdout.write(line + '\n')
const finish = (result) => process.stdout.write('\n@@RESULT@@' + JSON.stringify(result))
const git = (cwd, ...args) => {
  try { return execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 180000 }).trim() }
  catch { return null }
}
const changedFiles = () => {
  try { return execFileSync('git', ['-C', dir, 'status', '--porcelain', '--untracked-files=no'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 60000 }).split('\n').filter(Boolean).map((line) => line.slice(3)) }
  catch { return null }
}
const stateOf = () => ({ branch: git(dir, 'rev-parse', '--abbrev-ref', 'HEAD'), changed: changedFiles(), head: git(dir, 'rev-parse', 'HEAD'), upstream: git(dir, 'rev-parse', 'origin/production') })
const fromLogin = (script) => {
  try { return execFileSync('zsh', ['-lic', script], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 30000 }) }
  catch { return null }
}
const LOGIN_NAMES = ['PATH', 'GH_TOKEN', 'SLACK_REPORTER_TOKEN']
const loginEnv = () => {
  const printed = fromLogin("printf '%s\\0' " + LOGIN_NAMES.map((name) => '"$' + name + '"').join(' '))
  if (printed === null) return null
  const values = printed.split('\0')
  return Object.fromEntries(LOGIN_NAMES.map((name, at) => [name, values[at] || '']))
}
// With GH_TOKEN set, gh also checks the accounts in its config; the keychain one fails in an ssh session (the keychain
// is locked there) and makes gh auth status fail, so lifecycle refuses. An empty config of its own leaves only GH_TOKEN.
let ghConfig = null
const dropGhConfig = () => {
  if (!ghConfig) return
  try { fs.rmSync(ghConfig, { recursive: true, force: true }) } catch {}
  ghConfig = null
}
process.on('exit', dropGhConfig)
const SLACK_TOKEN = /^xoxb-[A-Za-z0-9-]+$/
const NO_SLACK = 'The Slack token is not set on this machine. Press Set up on the Deploy page and enter it.'
// The one of the login shell, else the one typed on the Deploy page.
const slackTokenOf = (login) => {
  if (login && SLACK_TOKEN.test(login.SLACK_REPORTER_TOKEN)) return login.SLACK_REPORTER_TOKEN
  try {
    const typed = fs.readFileSync(path.join(os.homedir(), '.pr-review', 'slack-reporter-token'), 'utf8').trim()
    return SLACK_TOKEN.test(typed) ? typed : ''
  } catch { return '' }
}
const succeeds = (command, args, env) => {
  try { execFileSync(command, args, { env, stdio: 'ignore', timeout: 60000 }); return true }
  catch (error) { return error.code === 'ENOENT' ? null : false }
}
const readiness = (env, slackSet, ghToken) => {
  if (!slackSet) return { ok: false, reason: NO_SLACK }
  const auth = succeeds('gh', ['auth', 'status'], env)
  if (auth === null) return { ok: false, reason: 'The GitHub command gh is not installed on this machine.' }
  if (!auth) return { ok: false, reason: 'GitHub login does not work on this machine' + (ghToken ? ', also not with its GH_TOKEN.' : ', and GH_TOKEN is not set in ~/.zshrc.') }
  if (!succeeds('gh', ['api', 'repos/anchor-g/mono/actions/workflows', '--jq', '.total_count'], env)) return { ok: false, reason: 'The GitHub login on this machine cannot read the Actions of anchor-g/mono (gh api repos/anchor-g/mono/actions/workflows fails).' }
  return { ok: true, reason: null }
}
`

// Runs on the deploy machine with `node -`. It refuses before lifecycle starts when the checkout is not exactly
// production as on origin, holds a lock so two runs never overlap there, and streams lifecycle's output as it comes.
export const DEPLOY_SCRIPT = DEPLOY_HELPERS + String.raw`
const lock = path.join(os.homedir(), '.pr-review', 'deploy.lock')
const STALE_MS = 45 * 60 * 1000
let locked = false
const release = () => {
  if (!locked) return
  locked = false
  try { fs.rmSync(lock, { recursive: true, force: true }) } catch {}
}
process.on('exit', release)
const takeLock = () => {
  fs.mkdirSync(path.dirname(lock), { recursive: true })
  try { fs.mkdirSync(lock); return (locked = true) } catch {}
  try {
    if (Date.now() - fs.statSync(lock).mtimeMs < STALE_MS) return false
    fs.rmSync(lock, { recursive: true, force: true })
    fs.mkdirSync(lock)
    return (locked = true)
  } catch { return false }
}
// A lifecycle someone started by hand in a terminal: a dry run beside it would reset the commit it is about to push.
// Only a process that runs it counts (node …/scripts/lifecycle.js, yarn lifecycle|deploy-freeze), not one that names it in a prompt.
const LIFECYCLE_WORDS = new Set(['lifecycle', 'deploy-freeze', 'deploy-freeze-lifted'])
const runsLifecycle = (words) => {
  const name = (word) => path.basename(word || '')
  if (name(words[0]) === 'node' && /(^|\/)scripts\/lifecycle\.js$/.test(words[1] || '')) return true
  const yarnAt = /^yarn(\.js|\.cjs)?$/.test(name(words[0])) ? 0 : name(words[0]) === 'node' && /^yarn(\.js|\.cjs)?$/.test(name(words[1])) ? 1 : -1
  return yarnAt >= 0 && LIFECYCLE_WORDS.has(words[yarnAt + 1])
}
const lifecycleByHand = () => {
  let listing = ''
  try { listing = execFileSync('ps', ['-ax', '-o', 'pid=,command='], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 15000 }) }
  catch (error) { listing = String(error.stdout || '') }
  for (const line of listing.split('\n')) {
    const found = /^\s*(\d+)\s+(.*)$/.exec(line)
    if (found && Number(found[1]) !== process.pid && runsLifecycle(found[2].trim().split(/\s+/))) return Number(found[1])
  }
  return null
}
const mono = path.resolve(dir, '..', 'mono')
const SHA = /^[0-9a-f]{7,40}$/
const isAncestor = (sha, of) => {
  try { execFileSync('git', ['-C', mono, 'merge-base', '--is-ancestor', sha, of], { stdio: 'ignore', timeout: 60000 }); return true }
  catch (error) { return error.status === 1 ? false : null }
}
// In production: an ancestor of an image production runs. Since: the oldest production commit in a row that holds it.
const checks = (shas) => {
  const answers = {}
  const wanted = (Array.isArray(shas) ? shas : []).filter((sha) => SHA.test(sha))
  if (wanted.length === 0) return answers
  const prod = (git(dir, 'log', 'origin/production', '--format=%H %cI', '-n', '40', '--', 'values.yaml') || '').split('\n').filter(Boolean).map((line) => line.split(' '))
  const images = new Map()
  const imagesAt = (commit) => {
    if (!images.has(commit)) images.set(commit, [...new Set((git(dir, 'show', commit + ':values.yaml') || '').match(/\b[0-9a-f]{40}\b/g) || [])])
    return images.get(commit)
  }
  const inProdAt = (sha, commit) => {
    const found = imagesAt(commit)
    if (found.length === 0) return null
    let unknown = false
    for (const image of found) {
      const answer = isAncestor(sha, image)
      if (answer === true) return true
      if (answer === null) unknown = true
    }
    return unknown ? null : false
  }
  for (const sha of wanted) {
    const now = prod.length > 0 ? inProdAt(sha, prod[0][0]) : null
    if (now !== true) { answers[sha] = { inProd: now, since: null }; continue }
    let since = null
    for (let at = 1; at < prod.length; at++) {
      const then = inProdAt(sha, prod[at][0])
      if (then === true) continue
      if (then === false) since = prod[at - 1][1]
      break
    }
    answers[sha] = { inProd: true, since }
  }
  return answers
}

const main = () => {
  let freeze = null
  const refuse = (reason) => { finish({ refused: reason, freeze }); release() }
  if (!fs.existsSync(path.join(dir, '.git'))) return refuse('The folder ' + dir + ' is not a copy of anchor-deployment.')
  if (!takeLock()) return refuse('Another check or deploy is running on this machine. Try again when it is done.')
  const byHand = lifecycleByHand()
  if (byHand !== null) return refuse('Somebody runs a deploy command by hand on this machine (process ' + byHand + '). Wait until it is done.')
  const before = stateOf()
  if (before.branch !== 'production') return refuse('anchor-deployment is on ' + (before.branch || 'no branch') + ', not on the branch production.')
  if (before.changed === null) return refuse('git status failed in ' + dir + '.')
  if (before.changed.length > 0) return refuse('anchor-deployment has changes that are not committed: ' + before.changed.slice(0, 5).join(', ') + '.')
  say('Reading the newest commits from GitHub…')
  if (git(dir, 'fetch', '--quiet', 'origin') === null) return refuse('GitHub could not be read (git fetch in anchor-deployment failed).')
  try { freeze = JSON.parse(git(dir, 'show', 'origin/production:deploy-settings.json') || '').deployFreeze === true } catch { freeze = null }
  const ahead = git(dir, 'rev-list', '--count', 'origin/production..HEAD')
  if (ahead !== '0') return refuse(ahead === null ? 'The branch production could not be read from GitHub.' : 'anchor-deployment has ' + ahead + ' commit(s) that are not on GitHub, and a deploy would push them.')
  if (INPUT.mode === 'deploy' && freeze !== false) return refuse(freeze ? 'Deploy freeze is on.' : 'The app could not see if there is a deploy freeze.')
  const fetched = git(dir, 'rev-parse', 'origin/production')

  const env = { ...process.env, NO_COLOR: '1', FORCE_COLOR: '0' }
  delete env.SLACK_REPORTER_TOKEN
  const login = INPUT.shell === 'login-zsh' ? loginEnv() : null
  if (INPUT.shell === 'login-zsh') {
    if (!login || !login.PATH) return refuse('The settings in ~/.zshrc could not be read on this machine.')
    env.PATH = login.PATH
  }
  const slackToken = login ? slackTokenOf(login) : 'made-up-token'
  const slackSet = SLACK_TOKEN.test(slackToken) || INPUT.shell !== 'login-zsh'
  if (INPUT.mode === 'dry') env.SLACK_REPORTER_TOKEN = 'unused-in-a-dry-run'
  else if (!slackSet) return refuse(NO_SLACK)
  else env.SLACK_REPORTER_TOKEN = slackToken
  const ghToken = (login && login.GH_TOKEN) || process.env.GH_TOKEN || ''
  if (ghToken) {
    env.GH_TOKEN = ghToken
    ghConfig = fs.mkdtempSync(path.join(os.tmpdir(), 'pr-review-gh-'))
    env.GH_CONFIG_DIR = ghConfig
  }

  const args = ['lifecycle', 'deploy', ...(INPUT.mode === 'dry' ? ['--dryRun'] : ['-m', INPUT.message]), ...(INPUT.force ? ['--force'] : [])]
  say('$ yarn ' + args.map((word) => (/\s/.test(word) ? JSON.stringify(word) : word)).join(' '))
  let ended = false
  const end = (code) => {
    if (ended) return
    ended = true
    const ready = INPUT.mode === 'dry' ? readiness(env, slackSet, ghToken) : undefined
    finish({ exitCode: code, freeze, before, fetched, after: stateOf(), checks: checks(INPUT.check), ready })
    dropGhConfig()
    release()
  }
  const child = spawn('yarn', args, { cwd: dir, env, stdio: ['ignore', 'pipe', 'pipe'] })
  child.stdout.on('data', (chunk) => process.stdout.write(chunk))
  child.stderr.on('data', (chunk) => process.stdout.write(chunk))
  child.on('error', (error) => { say('yarn could not start: ' + error.message); end(null) })
  child.on('close', (code) => end(code))
}
main()
`

const MARKER = '\n@@RESULT@@'
const MAX_OUTPUT = 200_000

export interface RemoteRun<A = RemoteAnswer> {
  output: string
  answer: A | null
  error: string | null
}

export const shownOutput = (stdout: string) => {
  const at = stdout.lastIndexOf(MARKER)
  return at === -1 ? stdout : stdout.slice(0, at)
}

export const runDeployScript = (input: DeployInput, host: string, onOutput: (output: string) => void, timeoutMs: number): Promise<RemoteRun> => runRemote(DEPLOY_SCRIPT, input, host, onOutput, timeoutMs)

// Runs one of the scripts above on a machine with `node -`; its answer is the JSON after the last marker.
export const runRemote = <A = RemoteAnswer>(script: string, input: unknown, host: string, onOutput: (output: string) => void, timeoutMs: number): Promise<RemoteRun<A>> =>
  new Promise((resolve) => {
    const child = spawnSsh(sshArgs('node -', host), host, { stdio: ['pipe', 'pipe', 'pipe'] })
    let stdout = ''
    let stderr = ''
    let settled = false
    const done = (run: RemoteRun<A>) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolve(run)
    }
    const timer = setTimeout(() => done({ output: shownOutput(stdout), answer: null, error: `${hostLabel(host)} did not finish within ${Math.round(timeoutMs / 60_000)} minutes, so the app stopped waiting for it` }), timeoutMs)
    child.stdout.on('data', (chunk: Buffer) => {
      stdout = (stdout + chunk.toString('utf8')).slice(-MAX_OUTPUT)
      onOutput(shownOutput(stdout))
    })
    child.stderr.on('data', (chunk: Buffer) => (stderr = (stderr + chunk.toString('utf8')).slice(-4000)))
    child.on('error', (error) => done({ output: shownOutput(stdout), answer: null, error: error.message }))
    child.on('close', (code) => {
      const at = stdout.lastIndexOf(MARKER)
      if (at === -1) return done({ output: shownOutput(stdout), answer: null, error: `${hostLabel(host)}: ${(stderr || stdout).trim().slice(-400) || `it exited with ${code}`}` })
      try {
        done({ output: shownOutput(stdout), answer: JSON.parse(stdout.slice(at + MARKER.length)) as A, error: null })
      } catch {
        done({ output: shownOutput(stdout), answer: null, error: `${hostLabel(host)} gave an answer the app cannot read` })
      }
    })
    child.stdin.end(`const INPUT = ${JSON.stringify(input)};\n${script}`)
  })
