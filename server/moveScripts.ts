import { COMMON } from './vm.ts'

// Everything here runs on a machine, and only ever reads from GitHub.
const GIT = String.raw`
const run = (dir, args) => execFileSync('git', ['-C', dir, '-c', 'core.hooksPath=/dev/null', ...args], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, timeout: 120000, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, GIT_OPTIONAL_LOCKS: '0', GIT_TERMINAL_PROMPT: '0' } })
const why = (error) => String((error && (error.stderr || error.message)) || error).trim().split('\n').filter(Boolean).slice(-2).join(' ').slice(0, 300)
`

// Puts a branch, as it is on GitHub, into a worktree of a machine that does not have it yet.
// With keepLocal it is the machine the work was on: its own commits that were not pushed are kept.
export const RESTORE_SCRIPT = String.raw`${COMMON}${GIT}
const stop = (error) => { finish({ error }); process.exit(0) }
const root = roots.find(matchesRepo)
if (!root) stop('The code of ' + INPUT.repo + ' is not on this machine')
const isIn = (older, newer) => { try { run(root, ['merge-base', '--is-ancestor', older, newer]); return true } catch { return false } }
try {
  // A worktree whose folder is gone still holds its branch.
  git(root, 'worktree', 'prune')
  run(root, ['fetch', '--quiet', 'origin', '+refs/heads/' + INPUT.branch + ':refs/remotes/origin/' + INPUT.branch])
  const pushed = run(root, ['rev-parse', 'refs/remotes/origin/' + INPUT.branch]).trim()
  const local = git(root, 'rev-parse', '--verify', '--quiet', 'refs/heads/' + INPUT.branch)
  const isAhead = Boolean(local) && local !== pushed && isIn(pushed, local)
  const head = INPUT.keepLocal && isAhead ? local : pushed
  const existing = worktrees().find((tree) => tree.branch === INPUT.branch)
  let target = existing ? existing.path : path.resolve(home, INPUT.folder)
  if (existing) {
    if (run(target, ['status', '--porcelain']).trim()) stop('There is already unfinished work for ' + INPUT.branch + ' in ' + target + ' on this machine')
    if (!isIn(existing.headSha, head)) stop('The worktree ' + target + ' on this machine has commits that are not pushed')
    run(target, ['reset', '--quiet', '--hard', head])
  } else {
    if (local && !isIn(local, head)) stop('The branch ' + INPUT.branch + ' on this machine has commits that are not pushed')
    if (fs.existsSync(target) && fs.readdirSync(target).length > 0) target = target + '-' + Date.now().toString(36)
    fs.mkdirSync(path.dirname(target), { recursive: true })
    run(root, ['worktree', 'add', '--quiet', '-B', INPUT.branch, target, head])
  }
  finish({ path: target, head, ahead: head !== pushed })
} catch (error) { finish({ error: why(error) }) }
`

export const PUSHED_SCRIPT = String.raw`${COMMON}${GIT}
const root = roots.find(matchesRepo)
if (!root) { finish({ error: 'The code of ' + INPUT.repo + ' is not on this machine' }); process.exit(0) }
try {
  const names = run(root, ['ls-remote', '--heads', 'origin', ...INPUT.branches.map((branch) => 'refs/heads/' + branch)])
  finish({ pushed: names.split('\n').filter(Boolean).map((line) => line.split('\trefs/heads/')[1]) })
} catch (error) { finish({ error: why(error) }) }
`

export const IS_THERE_SCRIPT = String.raw`${COMMON}
finish({ there: fs.existsSync(path.join(INPUT.path, '.git')) })
`

// Sessions that went on alone on a machine that was away, after their work moved to another one.
export const END_SESSIONS_SCRIPT = String.raw`
const { spawnSync } = require('child_process')
for (const id of INPUT.sessions) if (/^[0-9a-f-]{36}$/.test(id)) spawnSync('pkill', ['-f', id])
process.stdout.write('\n@@RESULT@@' + JSON.stringify({ ok: true }))
`
