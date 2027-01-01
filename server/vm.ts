import { spawn } from 'node:child_process'
import { spawnSsh } from './sshGate.ts'
import { runsHere } from './localRun.ts'
import { CPU_USE_PART } from './cpuUseScript.ts'
import { sshFailureState } from '../src/lib/machineHealth.ts'
import { LOCAL_HOST } from '../src/lib/sshCommand.ts'
import { homedir } from 'node:os'
import { join } from 'node:path'
import type { ClaudeProcess } from '../src/factory/activity/machineSessions.ts'
import { BUG_SKILLS } from '../src/hub/bugSkills.ts'
import type { CpuUse } from '../src/hub/cpuShare.ts'
import type { SignInKind } from '../src/lib/signIn.ts'
import type { UncommittedFile } from '../src/review/ownChanges.ts'

export const SSH_HOST = process.env.PR_REVIEW_SSH_HOST ?? 'dev-vm'
/** What the pages call the default machine. */
export const MACHINE_NAME = process.env.PR_REVIEW_MACHINE_NAME?.trim() || (SSH_HOST === LOCAL_HOST ? 'This machine' : SSH_HOST)
/** A host in a message: the machine the app runs on has a name, not an address. */
export const hostLabel = (host: string) => (host === LOCAL_HOST ? MACHINE_NAME : host)
const REMOTE_TIMEOUT_MS = 90_000

export const shellQuote = (value: string) => `'${value.replace(/'/g, `'\\''`)}'`

export const SSH_TARGET = /^([A-Za-z0-9_][A-Za-z0-9._-]*@)?[A-Za-z0-9][A-Za-z0-9._-]*$/

// The last word is the command. Here it stays as it is: `spawnSsh` gives it to a login shell itself.
export const sshArgs = (remoteCommand: string, host: string = SSH_HOST) =>
  runsHere(host) ? [remoteCommand] : ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=20', host, `bash -lc ${shellQuote(remoteCommand)}`]

const SHARED_PATH = `ControlPath=${join(homedir(), '.ssh', 'pr-review-%C')}`
const SHARED_SECONDS = 600

const sshExit = (args: string[]): Promise<number | null> =>
  new Promise((resolve) => {
    const child = spawn('ssh', args, { stdio: 'ignore' })
    child.on('error', () => resolve(null))
    child.on('close', resolve)
  })

const gatedExit = (args: string[], host: string): Promise<number | null> =>
  new Promise((resolve) => {
    const child = spawnSsh(args, host, { stdio: 'ignore' })
    child.on('error', () => resolve(null))
    child.on('close', resolve)
  })

const opening = new Map<string, Promise<void>>()

const openSharedConnection = (host: string): Promise<void> => {
  if (host === LOCAL_HOST) return Promise.resolve()
  const known = opening.get(host)
  if (known) return known
  const started = sshExit(['-o', SHARED_PATH, '-O', 'check', host])
    .then((code) =>
      code === 0
        ? 0
        : gatedExit(['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=20', '-o', SHARED_PATH, '-o', `ControlPersist=${SHARED_SECONDS}`, '-MNf', host], host),
    )
    .then(() => {
      opening.delete(host)
    })
  opening.set(host, started)
  return started
}

const dropSharedConnection = (host: string) => host !== LOCAL_HOST && void sshExit(['-o', SHARED_PATH, '-O', 'exit', host])

let repoFolderOf: (host: string) => string | null = () => null
/** Where a machine's own folder with the code is looked up; `machines.ts` keeps it. */
export const useRepoFolders = (find: (host: string) => string | null) => {
  repoFolderOf = find
}

export const noAnswerText = (host: string, timeoutMs: number, platform: string) =>
  `${hostLabel(host)} did not answer within ${timeoutMs / 1000}s${host === LOCAL_HOST && platform === 'darwin' ? '. If macOS asks on the screen whether node may open a folder, choose Allow, then check again' : ''}`

export const runRemoteNode = async <T>(script: string, input: unknown, host: string = SSH_HOST, timeoutMs: number = REMOTE_TIMEOUT_MS): Promise<T> => {
  const folder = repoFolderOf(host)
  await openSharedConnection(host)
  return new Promise((resolve, reject) => {
    const child = spawnSsh(['-o', SHARED_PATH, '-o', 'ControlMaster=no', ...sshArgs('node -', host)], host, { stdio: ['pipe', 'pipe', 'pipe'] })
    let stdout = ''
    let stderr = ''
    const timer = setTimeout(() => {
      child.kill()
      dropSharedConnection(host)
      reject(new Error(noAnswerText(host, timeoutMs, process.platform)))
    }, timeoutMs)
    child.stdout.on('data', (chunk) => (stdout += chunk))
    child.stderr.on('data', (chunk) => (stderr += chunk))
    child.on('error', (error) => {
      clearTimeout(timer)
      reject(error)
    })
    child.on('close', (code) => {
      clearTimeout(timer)
      const marker = stdout.lastIndexOf('\n@@RESULT@@')
      if (code !== 0 || marker === -1) {
        reject(new Error(`${hostLabel(host)}: ${(stderr || stdout).trim().slice(-400) || `${host === LOCAL_HOST ? 'the command' : 'ssh'} exited with ${code}`}`))
        return
      }
      try {
        resolve(JSON.parse(stdout.slice(marker + '\n@@RESULT@@'.length)) as T)
      } catch {
        reject(new Error(`${hostLabel(host)} returned unreadable output`))
      }
    })
    child.stdin.end(`const INPUT = ${JSON.stringify(input)};\nconst REPO_FOLDER = ${JSON.stringify(folder)};\nconst RUNS_HERE = ${host === LOCAL_HOST && process.platform === 'darwin'};\n${script}`)
  })
}

export const COMMON = String.raw`
const fs = require('fs'), path = require('path'), os = require('os')
const { execFileSync } = require('child_process')
const home = os.homedir()
const git = (dir, ...args) => {
  try { return execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim() }
  catch (error) { return null }
}
const dirs = (dir) => {
  try { return fs.readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => path.join(dir, e.name)) }
  catch { return [] }
}
const isRepo = (dir) => fs.existsSync(path.join(dir, '.git'))
const chosen = typeof REPO_FOLDER === 'string' && REPO_FOLDER ? REPO_FOLDER.replace(/^~(?=\/)/, home) : null
const origins = new Map()
const matchesRepo = (dir) => {
  if (!origins.has(dir)) origins.set(dir, (git(dir, 'remote', 'get-url', 'origin') || '').toLowerCase().replace(/\.git$/, ''))
  return origins.get(dir).endsWith(INPUT.repo.toLowerCase())
}
const usual = [...(chosen ? [chosen] : []), ...dirs(home), ...dirs(path.join(home, 'repos')), ...dirs(path.join(home, 'repos')).flatMap(dirs), ...dirs(path.join(home, 'code'))].filter(isRepo)
// Only looked at when the code is in none of the usual folders: macOS asks the person before a program may read Desktop or Documents.
const PLACES = ['Projects', 'dev', 'src', 'work', 'Desktop/Projects', 'Documents']
const visible = (dir) => dirs(dir).filter((one) => !/^(\.|node_modules$)/.test(path.basename(one)))
const inPlaces = () => PLACES.flatMap((place) => visible(path.join(home, place)).flatMap((dir) => (isRepo(dir) ? [dir] : visible(dir).filter(isRepo))))
const roots = typeof INPUT.repo !== 'string' || usual.some(matchesRepo) ? usual : [...usual, ...inPlaces()]
const worktrees = () => {
  const found = new Map()
  for (const root of roots) {
    if (!matchesRepo(root)) continue
    const listing = git(root, 'worktree', 'list', '--porcelain') || ''
    for (const block of listing.split('\n\n')) {
      const dir = (block.match(/^worktree (.+)$/m) || [])[1]
      const branch = (block.match(/^branch refs\/heads\/(.+)$/m) || [])[1]
      const head = (block.match(/^HEAD (.+)$/m) || [])[1]
      if (dir && !found.has(dir)) found.set(dir, { path: dir, branch: branch || null, headSha: head || '' })
    }
  }
  return [...found.values()]
}
const finish = (result) => process.stdout.write('\n@@RESULT@@' + JSON.stringify(result))
`

const TARGETS_SCRIPT = String.raw`${COMMON}
const firstPrompt = (file) => {
  try {
    const fd = fs.openSync(file, 'r'); const buffer = Buffer.alloc(300000)
    const read = fs.readSync(fd, buffer, 0, buffer.length, 0); fs.closeSync(fd)
    for (const line of buffer.toString('utf8', 0, read).split('\n')) {
      let entry; try { entry = JSON.parse(line) } catch { continue }
      if (entry.type !== 'user' || !entry.message) continue
      const content = entry.message.content
      const text = typeof content === 'string' ? content : (content.find((part) => part.type === 'text') || {}).text
      if (text && !text.trimStart().startsWith('<')) return text.trim().replace(/\s+/g, ' ').slice(0, 90)
    }
  } catch {}
  return ''
}
const sessionsOf = (dir) => {
  const folder = path.join(home, '.claude', 'projects', dir.replace(/[\/.]/g, '-'))
  let files = []
  try { files = fs.readdirSync(folder).filter((name) => /^[0-9a-f-]{36}\.jsonl$/.test(name)) } catch {}
  return files
    .map((name) => ({ id: name.slice(0, -6), file: path.join(folder, name), updatedAt: fs.statSync(path.join(folder, name)).mtime.toISOString() }))
    .map((session) => ({ ...session, cwd: dir }))
}
const ancestorsOf = (dir) => {
  const chain = []
  for (let current = dir; current.startsWith(home + path.sep); current = path.dirname(current)) chain.push(current)
  return chain
}
const recentSessions = (dir) => ancestorsOf(dir).flatMap(sessionsOf)
  .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, 15)
  .map(({ id, file, updatedAt, cwd }) => ({ id, updatedAt, cwd, title: firstPrompt(file) }))
// Folders where a Claude process runs now. Null when this machine cannot tell.
const liveFolders = () => {
  try {
    if (process.platform === 'darwin') return execFileSync('lsof', ['-a', '-d', 'cwd', '-c', 'claude', '-Fn'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).split('\n').filter((line) => line.startsWith('n')).map((line) => line.slice(1))
  } catch (error) { return error.status === 1 ? [] : null }
  try {
    return fs.readdirSync('/proc').filter((name) => /^\d+$/.test(name)).flatMap((pid) => {
      try {
        const words = fs.readFileSync('/proc/' + pid + '/cmdline', 'utf8').split('\0').slice(0, 2)
        return words.some((word) => path.basename(word) === 'claude') ? [fs.readlinkSync('/proc/' + pid + '/cwd')] : []
      } catch { return [] }
    })
  } catch { return null }
}
finish({
  live: liveFolders(),
  worktrees: worktrees().filter((tree) => tree.branch === INPUT.branch).map((tree) => ({ ...tree, sessions: recentSessions(tree.path) })),
  canCreate: roots.some(matchesRepo),
})
`

export const CREATE_SCRIPT = String.raw`${COMMON}
const root = roots.find(matchesRepo)
if (!root) { finish({ error: 'The code of ' + INPUT.repo + ' is not on this machine. Clone it there first.' }); process.exit(0) }
const existing = worktrees().find((tree) => tree.branch === INPUT.branch)
if (existing) { finish({ path: existing.path }); process.exit(0) }
const target = path.join(home, 'pr-review-worktrees', INPUT.repo.split('/')[1] + '-' + INPUT.number)
fs.mkdirSync(path.dirname(target), { recursive: true })
const run = (...args) => execFileSync('git', ['-C', root, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
const has = (ref) => git(root, 'rev-parse', '--verify', '--quiet', ref + '^{commit}') !== null
const local = 'refs/heads/' + INPUT.branch
const remote = 'refs/remotes/origin/' + INPUT.branch
const lastLine = (error) => String(error.stderr || error.message).trim().split('\n').filter(Boolean).pop().replace(/^(fatal|error): /, '').slice(0, 200)
try {
  if (has(local)) run('worktree', 'add', target, INPUT.branch)
  else {
    // One ref by name: a shallow clone that fetches master alone cannot guess origin/<branch>, and must stay as it is.
    git(root, 'fetch', '--quiet', 'origin', '+refs/heads/' + INPUT.branch + ':' + remote)
    if (has(remote)) run('worktree', 'add', '--no-track', '-b', INPUT.branch, target, remote)
    else {
      // A merged PR's branch is often deleted; GitHub keeps its last commit under the number of the PR.
      if (git(root, 'fetch', '--quiet', 'origin', 'pull/' + INPUT.number + '/head:' + local) === null) {
        finish({ error: 'The branch ' + INPUT.branch + ' is not on GitHub, so this machine cannot check it out.' })
        process.exit(0)
      }
      run('worktree', 'add', target, INPUT.branch)
    }
  }
  finish({ path: target })
} catch (error) {
  finish({ error: 'The app could not make a folder with ' + INPUT.branch + ' on this machine: ' + lastLine(error) })
}
`

const SKILL_SCRIPT = String.raw`
const fs = require('fs'), path = require('path'), os = require('os')
const dir = path.join(os.homedir(), '.claude', 'skills', INPUT.name)
fs.mkdirSync(dir, { recursive: true })
fs.writeFileSync(path.join(dir, 'SKILL.md'), INPUT.text)
process.stdout.write('\n@@RESULT@@' + JSON.stringify({ ok: true }))
`

const TOOL_SCRIPT = String.raw`
const fs = require('fs'), path = require('path'), os = require('os')
const dir = path.join(os.homedir(), '.pr-review')
fs.mkdirSync(dir, { recursive: true })
const target = path.join(dir, INPUT.name)
fs.writeFileSync(target, INPUT.text, { mode: 0o755 })
process.stdout.write('\n@@RESULT@@' + JSON.stringify({ path: target }))
`

export const syncTool = (name: string, text: string, host?: string) => runRemoteNode<{ path: string }>(TOOL_SCRIPT, { name, text }, host)

export const syncSkill = (name: string, text: string, host?: string) => runRemoteNode<{ ok: true }>(SKILL_SCRIPT, { name, text }, host)

const ROOT_SCRIPT = String.raw`${COMMON}
finish({ root: roots.find(matchesRepo) || null })
`

export const repoRoot = (repo: string, host?: string) => runRemoteNode<{ root: string | null }>(ROOT_SCRIPT, { repo }, host)

export interface VmSession {
  id: string
  updatedAt: string
  cwd: string
  title: string
}

export interface VmWorktree {
  path: string
  branch: string
  headSha: string
  sessions: VmSession[]
}

export interface VmTargets {
  live?: string[] | null
  worktrees: VmWorktree[]
  canCreate: boolean
}

const BRANCH = /^[A-Za-z0-9._][A-Za-z0-9._/-]*$/

export const assertBranch = (branch: string) => {
  if (!BRANCH.test(branch)) throw new Error('Unsupported branch name.')
  return branch
}

export const listTargets = (repo: string, branch: string, host?: string) =>
  runRemoteNode<VmTargets>(TARGETS_SCRIPT, { repo, branch: assertBranch(branch) }, host)

export const createWorktree = (repo: string, branch: string, number: number, host?: string) =>
  runRemoteNode<{ path?: string; error?: string }>(CREATE_SCRIPT, { repo, branch: assertBranch(branch), number }, host)

// A session answers only from the folder it was started in, and the checkout of a merged PR is often cleaned up.
const RESTORE_SCRIPT = String.raw`${COMMON}
if (fs.existsSync(INPUT.path)) { finish({ restored: false }); process.exit(0) }
const root = roots.find(matchesRepo)
if (!root || !INPUT.path.startsWith(home + path.sep)) { finish({ error: 'The checkout ' + INPUT.path + ' is gone and could not be made again.' }); process.exit(0) }
const run = (...args) => execFileSync('git', ['-C', root, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
try {
  run('fetch', 'origin', 'pull/' + INPUT.number + '/head')
  const sha = run('rev-parse', 'FETCH_HEAD').trim()
  run('worktree', 'prune')
  fs.mkdirSync(path.dirname(INPUT.path), { recursive: true })
  run('worktree', 'add', '--detach', INPUT.path, sha)
  finish({ restored: true })
} catch (error) {
  finish({ error: 'The checkout of this PR is gone and could not be made again: ' + String(error.stderr || error.message).trim().slice(-300) })
}
`

export const restoreCheckout = async (repo: string, number: number, worktree: string, host?: string): Promise<boolean> => {
  const { restored, error } = await runRemoteNode<{ restored?: boolean; error?: string }>(RESTORE_SCRIPT, { repo, number, path: worktree }, host)
  if (error) throw new Error(error)
  return restored === true
}

const TRANSCRIPT_SCRIPT = String.raw`
const fs = require('fs'), path = require('path'), os = require('os'), readline = require('readline')
const projects = path.join(os.homedir(), '.claude', 'projects')
const name = INPUT.sessionId + '.jsonl'
const finish = (result) => process.stdout.write('\n@@RESULT@@' + JSON.stringify(result))
const locate = () => {
  const direct = path.join(projects, INPUT.cwd.replace(/[\/.]/g, '-'), name)
  if (fs.existsSync(direct)) return direct
  let folders = []
  try { folders = fs.readdirSync(projects) } catch {}
  for (const folder of folders) {
    const candidate = path.join(projects, folder, name)
    if (fs.existsSync(candidate)) return candidate
  }
  return null
}
const clip = (text) => text.length > INPUT.maxChars
  ? text.slice(0, INPUT.maxChars) + '\n… (' + (text.length - INPUT.maxChars) + ' more characters)'
  : text
const toolLine = (part) => {
  const input = part.input || {}
  const detail = input.file_path || input.command || input.pattern || input.description || input.prompt || ''
  return (part.name + ' ' + String(detail).replace(/\s+/g, ' ').slice(0, 160)).trim()
}
const main = async () => {
  const file = locate()
  if (!file) return finish({ entries: [], total: 0, missing: true })
  const entries = []
  let total = 0
  const push = (entry) => {
    total++
    entries.push(entry)
    if (entries.length > INPUT.limit) entries.shift()
  }
  const reader = readline.createInterface({ input: fs.createReadStream(file, 'utf8'), crlfDelay: Infinity })
  for await (const line of reader) {
    let entry
    try { entry = JSON.parse(line) } catch { continue }
    if (entry.isSidechain || entry.isMeta || !entry.message) continue
    const content = entry.message.content
    const at = entry.timestamp || ''
    if (entry.type === 'user') {
      const text = typeof content === 'string'
        ? content
        : Array.isArray(content) ? content.filter((part) => part.type === 'text').map((part) => part.text).join('\n') : ''
      if (!text.trim()) continue
      const role = entry.isCompactSummary ? 'summary' : text.trimStart().startsWith('<') ? 'note' : 'user'
      push({ role, text: clip(text), at })
    }
    if (entry.type === 'assistant' && Array.isArray(content)) {
      for (const part of content) {
        if (part.type === 'text' && part.text && part.text.trim()) push({ role: 'assistant', text: clip(part.text), at })
        if (part.type === 'tool_use') push({ role: 'tool', text: toolLine(part), at })
      }
    }
  }
  finish({ entries, total, missing: false })
}
main().catch((error) => finish({ entries: [], total: 0, missing: false, error: String(error && error.message || error) }))
`

export interface TranscriptEntry {
  role: 'user' | 'assistant' | 'tool' | 'note' | 'summary'
  text: string
  at: string
}

export interface Transcript {
  entries: TranscriptEntry[]
  total: number
  missing: boolean
  error?: string
}

const MAX_ENTRY_CHARS = 12_000

export const readTranscript = (cwd: string, sessionId: string, limit: number, host?: string) =>
  runRemoteNode<Transcript>(TRANSCRIPT_SCRIPT, { cwd, sessionId, limit, maxChars: MAX_ENTRY_CHARS }, host)

export const STATE_SCRIPT = String.raw`
const fs = require('fs'), path = require('path')
const { execFileSync } = require('child_process')
const git = (...args) => {
  try { return execFileSync('git', ['-C', INPUT.path, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim() }
  catch (error) { return null }
}
const gitDir = git('rev-parse', '--absolute-git-dir')
let reason = null
let uncommitted = []
const writtenAt = (file) => {
  try { return fs.statSync(path.join(INPUT.path, file)).mtime.toISOString() }
  catch (error) { return null }
}
if (!gitDir) reason = 'the checkout could not be read'
else {
  const has = (name) => fs.existsSync(path.join(gitDir, name))
  if (has('MERGE_HEAD')) reason = 'a merge is in progress and not committed'
  else if (has('rebase-merge') || has('rebase-apply')) reason = 'a rebase is in progress'
  else if (has('CHERRY_PICK_HEAD')) reason = 'a cherry-pick is in progress'
  else if (has('REVERT_HEAD')) reason = 'a revert is in progress'
  else if (has('index.lock')) reason = 'git is running there right now'
  else {
    const changed = (git('status', '--porcelain', '--untracked-files=no') || '').split('\n').filter(Boolean)
    if (changed.length > 0) reason = changed.length + ' file' + (changed.length === 1 ? ' has' : 's have') + ' uncommitted changes'
    uncommitted = changed.map((line) => line.replace(/^[ MADRCUT]{1,2} /, '').split(' -> ').pop()).map((file) => ({ path: file, at: writtenAt(file) }))
  }
}
process.stdout.write('\n@@RESULT@@' + JSON.stringify({ busy: reason !== null, reason, head: git('rev-parse', 'HEAD'), uncommitted }))
`

export interface WorktreeState {
  busy: boolean
  reason: string | null
  head: string | null
  uncommitted?: UncommittedFile[]
}

export const worktreeState = (worktree: string, host?: string) => runRemoteNode<WorktreeState>(STATE_SCRIPT, { path: worktree }, host)

export interface VmStatus {
  state: 'ok' | 'login' | 'rebooting' | 'unreachable'
  detail: string
  checkedAt: string
  since?: string
}

const STATUS_FRESH_MS = 8000
const STATUS_TIMEOUT_SECONDS = 12

const lastStatus = new Map<string, VmStatus>()
const rebootingSince = new Map<string, string>()
const checkingStatus = new Map<string, Promise<VmStatus>>()

const checkVm = (host: string): Promise<VmStatus> =>
  new Promise((resolve) => {
    if (host === LOCAL_HOST) return resolve({ state: 'ok', detail: '', checkedAt: new Date().toISOString() })
    const child = spawnSsh(['-o', 'BatchMode=yes', '-o', `ConnectTimeout=${STATUS_TIMEOUT_SECONDS}`, host, 'true'], host, { stdio: ['ignore', 'ignore', 'pipe'] })
    let stderr = ''
    const answer = (state: VmStatus['state'], detail: string) => resolve({ state, detail, checkedAt: new Date().toISOString() })
    const timer = setTimeout(() => {
      child.kill()
      answer('unreachable', `${host} did not answer within ${STATUS_TIMEOUT_SECONDS + 8}s`)
    }, (STATUS_TIMEOUT_SECONDS + 8) * 1000)
    child.stderr.on('data', (chunk) => (stderr = (stderr + chunk).slice(-600)))
    child.on('error', (error) => {
      clearTimeout(timer)
      answer('unreachable', error.message)
    })
    child.on('close', (code) => {
      clearTimeout(timer)
      if (code === 0) return answer('ok', '')
      answer(sshFailureState(stderr), stderr.trim().split('\n').slice(-2).join(' ') || `ssh exited with code ${code}`)
    })
  })

export const vmStatus = (fresh: boolean, host: string = SSH_HOST): Promise<VmStatus> => {
  const last = lastStatus.get(host)
  if (!fresh && last && Date.now() - Date.parse(last.checkedAt) < STATUS_FRESH_MS) return Promise.resolve(last)
  const running = checkingStatus.get(host)
  if (running) return running
  const check = checkVm(host).then((checked) => {
    if (checked.state !== 'rebooting') rebootingSince.delete(host)
    else if (!rebootingSince.has(host)) rebootingSince.set(host, checked.checkedAt)
    const status = checked.state === 'rebooting' ? { ...checked, since: rebootingSince.get(host) } : checked
    lastStatus.set(host, status)
    checkingStatus.delete(host)
    return status
  })
  checkingStatus.set(host, check)
  return check
}

// What is known about the machine, asked again only when that is older than `withinMs`.
export const recentStatus = (host: string, withinMs: number): Promise<VmStatus> => {
  const last = lastStatus.get(host)
  return last && Date.now() - Date.parse(last.checkedAt) < withinMs ? Promise.resolve(last) : vmStatus(false, host)
}

// For pages that must not wait for a machine: what was known last. `changed` runs when a new look says something else.
export const knownStatus = (host: string, withinMs: number, changed: () => void): VmStatus | null => {
  const last = lastStatus.get(host) ?? null
  if (!last || Date.now() - Date.parse(last.checkedAt) > withinMs) void vmStatus(false, host).then((now) => now.state !== (last?.state ?? 'ok') && changed())
  return last
}

// `gh auth status` fails when any stored account cannot be read, such as a keyring account over ssh; gh itself uses the active one.
export const GH_LOGGED_IN = 'gh auth token >/dev/null 2>&1'

// Each Claude process: its session file (~/.claude/sessions/<pid>.json) when Claude Code wrote one, else the id on its command line and the folder it runs in.
// Only these fields leave the machine; the command line holds prompts and never does.
const SESSIONS_PART = String.raw`
const SESSION_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const MAX_LISTED = 80
const secondsOf = (etime) => {
  const parts = /^(?:(\d+)-)?(?:(\d+):)?(\d+):(\d+)$/.exec(etime || '')
  return parts ? Number(parts[1] || 0) * 86400 + Number(parts[2] || 0) * 3600 + Number(parts[3]) * 60 + Number(parts[4]) : null
}
const sessionFile = (pid) => {
  try { const file = JSON.parse(fs.readFileSync(path.join(home, '.claude', 'sessions', pid + '.json'), 'utf8')); return typeof file === 'object' && file ? file : null }
  catch { return null }
}
const idOnLine = (words) => {
  for (const name of ['--session-id', '--resume', '-r']) {
    const at = words.indexOf(name)
    if (at >= 0 && SESSION_UUID.test(words[at + 1] || '')) return words[at + 1]
  }
  return null
}
const procFolder = (pid) => { try { return fs.readlinkSync('/proc/' + pid + '/cwd') } catch { return null } }
const lsofFolders = (pids) => {
  if (os.platform() !== 'darwin' || pids.length === 0) return {}
  let listing = ''
  try { listing = execFileSync('lsof', ['-a', '-d', 'cwd', '-Fpn', '-p', pids.join(',')], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 10000 }) }
  catch (error) { listing = String(error.stdout || '') }
  const folders = {}
  let pid = null
  for (const line of listing.split('\n')) {
    if (line[0] === 'p') pid = Number(line.slice(1))
    else if (line[0] === 'n' && pid !== null) folders[pid] = line.slice(1)
  }
  return folders
}
// macOS holds a background program at a file in these folders until the person answers a question on the screen. The code of the app is worth that question; the branch of some other session is not.
const guardedPlace = (dir) => ['Desktop', 'Documents', 'Downloads'].map((place) => path.join(home, place)).find((place) => dir === place || dir.startsWith(place + path.sep)) || null
const wouldAsk = (dir) => {
  const place = typeof RUNS_HERE !== 'undefined' && RUNS_HERE ? guardedPlace(dir) : null
  return place !== null && guardedPlace(repoRoot || home) !== place
}
const branchOf = (dir) => {
  if (wouldAsk(dir)) return null
  for (let at = dir; at && at !== path.dirname(at); at = path.dirname(at)) {
    const dotGit = path.join(at, '.git')
    let gitDir
    try { gitDir = fs.statSync(dotGit).isDirectory() ? dotGit : path.resolve(at, (/^gitdir: (.+)$/m.exec(fs.readFileSync(dotGit, 'utf8')) || [])[1] || '.') }
    catch { continue }
    try {
      const head = fs.readFileSync(path.join(gitDir, 'HEAD'), 'utf8').trim()
      const ref = /^ref: refs\/heads\/(.+)$/.exec(head)
      return ref ? ref[1] : head.slice(0, 7) || null
    } catch { return null }
  }
  return null
}
const stateOf = (file, words) => {
  if (file && file.status === 'busy') return 'running'
  if (file && file.status === 'idle') return 'idle'
  return !file && (words.includes('-p') || words.includes('--print')) ? 'running' : 'unknown'
}
const MAX_NAME = 120
// The name given with /rename: the last custom-title line of each transcript, found by grep so no transcript is read whole. Only the name is kept.
const renamedTitles = (sessions) => {
  const files = new Map()
  for (const { id, cwd } of sessions) {
    if (!id || !cwd) continue
    const file = path.join(home, '.claude', 'projects', cwd.replace(/[^A-Za-z0-9]/g, '-'), id + '.jsonl')
    if (fs.existsSync(file)) files.set(file, id)
  }
  if (files.size === 0) return {}
  let found = ''
  try { found = execFileSync('grep', ['-H', '-F', '"type":"custom-title"', ...files.keys()], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 10000, maxBuffer: 8 * 1024 * 1024 }) }
  catch (error) { found = String(error.stdout || '') }
  const titles = {}
  for (const line of found.split('\n')) {
    const file = [...files.keys()].find((known) => line.startsWith(known + ':'))
    if (!file) continue
    try {
      const entry = JSON.parse(line.slice(file.length + 1))
      if (entry.type === 'custom-title' && typeof entry.customTitle === 'string' && entry.customTitle.trim()) titles[files.get(file)] = entry.customTitle.trim().slice(0, MAX_NAME)
    } catch {}
  }
  return titles
}
const timeOf = (value) => (typeof value === 'number' && value > 0 ? new Date(value).toISOString() : null)
const claudeSessions = (claudes) => {
  const listed = claudes.slice(0, MAX_LISTED).map((proc) => ({ ...proc, file: sessionFile(proc.pid) }))
  const unplaced = listed.filter((proc) => typeof (proc.file || {}).cwd !== 'string').map((proc) => proc.pid)
  const fromLsof = lsofFolders(unplaced)
  const branches = new Map()
  const placed = listed.map((proc) => {
    const { pid, words, file } = proc
    const cwd = file && typeof file.cwd === 'string' ? file.cwd : (fromLsof[pid] || procFolder(pid))
    const named = file && typeof file.sessionId === 'string' && SESSION_UUID.test(file.sessionId) ? file.sessionId : null
    return { ...proc, cwd, id: named || idOnLine(words) }
  })
  const renamed = renamedTitles(placed)
  return placed.map(({ pid, etime, cpu, words, file, cwd, id }) => {
    if (cwd && !branches.has(cwd)) branches.set(cwd, branchOf(cwd))
    const ownName = file && file.nameSource === 'user' && typeof file.name === 'string' && file.name.trim() ? file.name.trim().slice(0, MAX_NAME) : null
    return {
      pid,
      sessionId: id,
      name: (id && renamed[id]) || ownName,
      cwd: cwd || null,
      branch: cwd ? branches.get(cwd) : null,
      state: stateOf(file, words),
      upSeconds: secondsOf(etime),
      lastAt: file ? timeOf(file.statusUpdatedAt) || timeOf(file.updatedAt) : null,
      cpu: Number.isFinite(cpu) ? cpu : null,
    }
  })
}
`

// An expression for a script on a machine: which of the bug skills Claude does not find there.
export const MISSING_SKILLS = String.raw`${JSON.stringify(BUG_SKILLS)}.filter((name) => !require('fs').existsSync(require('path').join(require('os').homedir(), '.claude', 'skills', name, 'SKILL.md')))`

export const LOAD_SCRIPT = String.raw`${COMMON}
const sh = (command, timeout = 20000) => {
  // A login shell may drop folders this script was started with, such as the one node came from.
  try { return execFileSync('bash', ['-lc', 'PATH="$PATH:$FOUND_PATH"; ' + command], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout, env: { ...process.env, FOUND_PATH: process.env.PATH } }).trim() }
  catch { return null }
}
${SESSIONS_PART}
${CPU_USE_PART}
const problems = [], signIns = []
if (os.platform() !== 'linux' && os.platform() !== 'darwin') problems.push('It runs ' + os.platform() + '. Following a Claude run needs Linux or macOS.')
const repoRoot = roots.find(matchesRepo) || null
if (chosen && repoRoot !== chosen) problems.push(chosen + ', the folder chosen for this machine, does not have the code of ' + INPUT.repo + '. Choose another folder in Settings › Connections.')
else if (!repoRoot) problems.push('The code of ' + INPUT.repo + ' was not found. Clone it, or choose its folder in Settings › Connections.')
if (sh('command -v claude') === null) problems.push('Claude Code (claude) is not installed.')
else if (/"loggedIn":\s*false/.test(sh('claude auth status 2>/dev/null; true') || '')) { problems.push('Claude Code is not signed in. Sign in under Settings › Connections.'); signIns.push('claude') }
if (sh('command -v gh') === null) problems.push('The GitHub CLI (gh) is not installed.')
else if (sh(${JSON.stringify(GH_LOGGED_IN)}, 10000) === null) { problems.push('GitHub is not signed in. Sign in under Settings › Connections.'); signIns.push('github') }
let freeMem = os.freemem()
try {
  const available = (fs.readFileSync('/proc/meminfo', 'utf8').match(/^MemAvailable:\s+(\d+) kB/m) || [])[1]
  if (available) freeMem = Number(available) * 1024
} catch {}
if (os.platform() === 'darwin') {
  const stats = sh('vm_stat') || ''
  const pageSize = Number((stats.match(/page size of (\d+) bytes/) || [])[1]) || 0
  const pages = (name) => Number((stats.match(new RegExp('^Pages ' + name + ':\\s+(\\d+)', 'm')) || [])[1]) || 0
  const reclaimable = (pages('free') + pages('inactive') + pages('speculative') + pages('purgeable')) * pageSize
  if (reclaimable > freeMem) freeMem = reclaimable
}
const cpuTimes = () => os.cpus().reduce((sum, cpu) => { const t = cpu.times; return { busy: sum.busy + t.user + t.nice + t.sys + t.irq, all: sum.all + t.user + t.nice + t.sys + t.irq + t.idle } }, { busy: 0, all: 0 })
const before = cpuTimes(), useBefore = cpuMoment()
execFileSync('sleep', ['1'])
const after = cpuTimes(), useAfter = cpuMoment()
const cpuUsed = after.all > before.all ? Math.min(1, Math.max(0, (after.busy - before.busy) / (after.all - before.all))) : undefined
const herdr = /status: running/.test(sh('herdr status server 2>/dev/null') || '')
let freeDisk = null
try { const stat = fs.statfsSync(home); freeDisk = stat.bavail * stat.bsize } catch {}
const claudes = (sh('ps -ww -eo pid=,etime=,pcpu=,args=') || '').split('\n').flatMap((line) => {
  const found = line.trim().match(/^(\d+)\s+(\S+)\s+([\d.,]+)\s+(.*)$/)
  if (!found) return []
  const words = found[4].trim().split(/\s+/)
  return path.basename(words[0]) === 'claude' ? [{ pid: Number(found[1]), etime: found[2], cpu: Number(found[3].replace(',', '.')), words }] : []
})
const sessions = claudes.length
finish({ problems, signIns, repoRoot, cpus: os.cpus().length, load1: os.loadavg()[0], freeMemBytes: freeMem, totalMemBytes: os.totalmem(), freeDiskBytes: freeDisk, sessions, cpuUsed, herdr, claude: claudeSessions(claudes), cpuUse: cpuUseBetween(useBefore, useAfter, claudes.map((proc) => proc.pid)), missingSkills: ${MISSING_SKILLS} })
`

export interface RemoteLoad {
  problems: string[]
  signIns?: SignInKind[]
  repoRoot?: string | null
  cpus: number
  load1: number
  freeMemBytes: number
  totalMemBytes: number
  freeDiskBytes: number | null
  sessions: number
  cpuUsed?: number
  herdr: boolean
  claude?: ClaudeProcess[]
  cpuUse?: CpuUse
  missingSkills?: string[]
}

const LOAD_TIMEOUT_MS = 45_000

export const readLoad = (repo: string, host: string) => runRemoteNode<RemoteLoad>(LOAD_SCRIPT, { repo }, host, LOAD_TIMEOUT_MS)

const MAX_COMMAND_OUTPUT = 40_000

export const runAsUser = async (host: string, cwd: string, command: string, timeoutMs: number): Promise<{ exitCode: number | null; output: string }> => {
  await openSharedConnection(host)
  return new Promise((resolve) => {
    const child = spawnSsh(['-o', SHARED_PATH, '-o', 'ControlMaster=no', ...sshArgs(`cd ${shellQuote(cwd)} && ${command}`, host)], host, { stdio: ['ignore', 'pipe', 'pipe'] })
    let output = ''
    const keep = (chunk: Buffer) => {
      output = (output + chunk.toString('utf8')).slice(-MAX_COMMAND_OUTPUT)
    }
    let timedOut = false
    const timer = setTimeout(() => {
      timedOut = true
      child.kill()
    }, timeoutMs)
    child.stdout.on('data', keep)
    child.stderr.on('data', keep)
    child.on('error', (error) => {
      clearTimeout(timer)
      resolve({ exitCode: null, output: `${output}\nCould not start ${host === LOCAL_HOST ? 'bash' : 'ssh'}: ${error.message}` })
    })
    child.on('close', (code) => {
      clearTimeout(timer)
      resolve({ exitCode: timedOut ? null : code, output })
    })
  })
}
