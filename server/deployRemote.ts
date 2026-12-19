import { spawnSsh } from './sshGate.ts'
import { sshArgs } from './vm.ts'
import type { Check } from '../src/deploy/deployState.ts'

export interface DeployInput {
  dir: string
  mode: 'dry' | 'deploy'
  message: string
  force: boolean
  // Commits to look for in production: what the machine proves is the only "in production" the app claims.
  check: string[]
  // login-zsh: PATH and SLACK_REPORTER_TOKEN as Matan's terminal has them; none: the sandbox and the tests.
  shell: 'login-zsh' | 'none'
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
  after?: CheckoutState
  checks?: Record<string, Check>
}

// Runs on the deploy machine with `node -`. It refuses before lifecycle starts when the checkout is not exactly
// production as on origin, holds a lock so two runs never overlap there, and streams lifecycle's output as it comes.
export const DEPLOY_SCRIPT = String.raw`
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
const fromLogin = (script) => {
  try { return execFileSync('zsh', ['-lic', script], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 30000 }) }
  catch { return null }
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
  if (!fs.existsSync(path.join(dir, '.git'))) return refuse('There is no git checkout at ' + dir + '.')
  if (!takeLock()) return refuse('Another dry run or deploy is running on this machine.')
  const byHand = lifecycleByHand()
  if (byHand !== null) return refuse('A lifecycle command is already running on this machine (pid ' + byHand + ').')
  const before = stateOf()
  if (before.branch !== 'production') return refuse('anchor-deployment is on ' + (before.branch || 'no branch') + ', not on production.')
  if (before.changed === null) return refuse('git status failed in ' + dir + '.')
  if (before.changed.length > 0) return refuse('anchor-deployment has uncommitted changes: ' + before.changed.slice(0, 5).join(', ') + '.')
  say('Fetching origin in anchor-deployment…')
  if (git(dir, 'fetch', '--quiet', 'origin') === null) return refuse('git fetch in anchor-deployment failed.')
  try { freeze = JSON.parse(git(dir, 'show', 'origin/production:deploy-settings.json') || '').deployFreeze === true } catch { freeze = null }
  const ahead = git(dir, 'rev-list', '--count', 'origin/production..HEAD')
  if (ahead !== '0') return refuse(ahead === null ? 'origin/production could not be read.' : 'anchor-deployment has ' + ahead + ' local commit(s) that are not on origin/production, and a deploy would push them.')
  if (INPUT.mode === 'deploy' && freeze !== false) return refuse(freeze ? 'The deploy freeze is on.' : 'The deploy freeze could not be read from origin/production.')

  const env = { ...process.env, NO_COLOR: '1', FORCE_COLOR: '0' }
  delete env.SLACK_REPORTER_TOKEN
  if (INPUT.shell === 'login-zsh') {
    const loginPath = fromLogin('print -rn -- "$PATH"')
    if (!loginPath) return refuse('The PATH of the login shell could not be read.')
    env.PATH = loginPath
  }
  if (INPUT.mode === 'dry') env.SLACK_REPORTER_TOKEN = 'unused-in-a-dry-run'
  else if (INPUT.shell === 'login-zsh') {
    const token = fromLogin('print -rn -- "$SLACK_REPORTER_TOKEN"') || ''
    if (!/^xoxb-[A-Za-z0-9-]+$/.test(token)) return refuse('SLACK_REPORTER_TOKEN is not set in the login shell of this machine.')
    env.SLACK_REPORTER_TOKEN = token
  } else env.SLACK_REPORTER_TOKEN = 'made-up-token'

  const args = ['lifecycle', 'deploy', ...(INPUT.mode === 'dry' ? ['--dryRun'] : ['-m', INPUT.message]), ...(INPUT.force ? ['--force'] : [])]
  say('$ yarn ' + args.map((word) => (/\s/.test(word) ? JSON.stringify(word) : word)).join(' '))
  let ended = false
  const end = (code) => {
    if (ended) return
    ended = true
    finish({ exitCode: code, freeze, before, after: stateOf(), checks: checks(INPUT.check) })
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

export interface RemoteRun {
  output: string
  answer: RemoteAnswer | null
  error: string | null
}

export const shownOutput = (stdout: string) => {
  const at = stdout.lastIndexOf(MARKER)
  return at === -1 ? stdout : stdout.slice(0, at)
}

export const runDeployScript = (input: DeployInput, host: string, onOutput: (output: string) => void, timeoutMs: number): Promise<RemoteRun> =>
  new Promise((resolve) => {
    const child = spawnSsh(sshArgs('node -', host), host, { stdio: ['pipe', 'pipe', 'pipe'] })
    let stdout = ''
    let stderr = ''
    let settled = false
    const done = (run: RemoteRun) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolve(run)
    }
    const timer = setTimeout(() => done({ output: shownOutput(stdout), answer: null, error: `${host} did not finish within ${Math.round(timeoutMs / 60_000)} minutes; the app stopped following it` }), timeoutMs)
    child.stdout.on('data', (chunk: Buffer) => {
      stdout = (stdout + chunk.toString('utf8')).slice(-MAX_OUTPUT)
      onOutput(shownOutput(stdout))
    })
    child.stderr.on('data', (chunk: Buffer) => (stderr = (stderr + chunk.toString('utf8')).slice(-4000)))
    child.on('error', (error) => done({ output: shownOutput(stdout), answer: null, error: error.message }))
    child.on('close', (code) => {
      const at = stdout.lastIndexOf(MARKER)
      if (at === -1) return done({ output: shownOutput(stdout), answer: null, error: `${host}: ${(stderr || stdout).trim().slice(-400) || `ssh exited with ${code}`}` })
      try {
        done({ output: shownOutput(stdout), answer: JSON.parse(stdout.slice(at + MARKER.length)) as RemoteAnswer, error: null })
      } catch {
        done({ output: shownOutput(stdout), answer: null, error: `${host} returned unreadable output` })
      }
    })
    child.stdin.end(`const INPUT = ${JSON.stringify(input)};\n${DEPLOY_SCRIPT}`)
  })
