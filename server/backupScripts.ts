import { COMMON } from './vm.ts'

// Everything here runs on the machine, next to a Claude session that may be working in the same folder.
// The snapshot goes through an index file of its own, so the files, the index and the branch of the session stay as they are.
const PUSH_SAFELY = String.raw`
const WIP = /^refs\/pr-review-wip\/[a-z0-9][a-z0-9._-]*\/[a-z0-9-]+$/
const TIMEOUT = 120000
const run = (dir, args, extra = {}) => execFileSync('git', ['-C', dir, '-c', 'core.hooksPath=/dev/null', ...args], { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, timeout: TIMEOUT, stdio: ['pipe', 'pipe', 'pipe'], ...extra, env: { ...process.env, GIT_OPTIONAL_LOCKS: '0', GIT_TERMINAL_PROMPT: '0', ...(extra.env || {}) } })
const why = (error) => String((error && (error.stderr || error.message)) || error).trim().split('\n').filter(Boolean).slice(-2).join(' ').slice(0, 300)
const pathsOf = (text) => text.split('\0').filter(Boolean)
`

export const SNAPSHOT_SCRIPT = String.raw`${COMMON}${PUSH_SAFELY}
const SECRET = INPUT.secret.map((pattern) => new RegExp(pattern))
const looksSecret = (file) => SECRET.some((pattern) => pattern.test(file.toLowerCase()))
const PRIVATE_KEY = /-----BEGIN [A-Z ]*PRIVATE KEY/
const MAX_FILE = 5 * 1024 * 1024
const MAX_FILES = 2000
const MAX_TOTAL = 50 * 1024 * 1024
const DEFAULT = new Set(['master', 'main'])

const sizeOf = (file) => { try { return fs.lstatSync(file).size } catch { return 0 } }
const isThere = (file) => { try { fs.lstatSync(file); return true } catch { return false } }
const keptOut = (dir, file) => {
  if (looksSecret(file)) return true
  try {
    const full = path.join(dir, file), stat = fs.lstatSync(full)
    if (stat.isSymbolicLink()) return false
    if (!stat.isFile() || stat.size > MAX_FILE) return true
    const fd = fs.openSync(full, 'r'), head = Buffer.alloc(4096)
    const read = fs.readSync(fd, head, 0, head.length, 0)
    fs.closeSync(fd)
    return PRIVATE_KEY.test(head.toString('latin1', 0, read))
  } catch { return true }
}

const snapshot = (dir, ref, last) => {
  if (!WIP.test(ref)) throw new Error('not a backup name')
  const base = run(dir, ['rev-parse', 'HEAD']).trim()
  const branch = git(dir, 'symbolic-ref', '--quiet', '--short', 'HEAD')
  const gitDir = run(dir, ['rev-parse', '--absolute-git-dir']).trim()
  const index = path.join(gitDir, 'pr-review-wip.index.' + process.pid)
  const env = { GIT_INDEX_FILE: index, GIT_AUTHOR_NAME: 'Software Factory', GIT_AUTHOR_EMAIL: 'backup@localhost', GIT_COMMITTER_NAME: 'Software Factory', GIT_COMMITTER_EMAIL: 'backup@localhost' }
  try {
    const own = run(dir, ['rev-parse', '--git-path', 'index']).trim()
    const ownIndex = path.isAbsolute(own) ? own : path.join(dir, own)
    if (fs.existsSync(ownIndex)) {
      // Git trusts a file that is older than the index. A copy is newer than the index it came from, so it gets the old time back, rounded down.
      const made = Math.floor(fs.statSync(ownIndex).mtimeMs / 1000)
      fs.copyFileSync(ownIndex, index)
      fs.utimesSync(index, made, made)
    }
    const skipped = []
    const changedTracked = pathsOf(run(dir, ['diff-files', '--name-only', '-z'], { env }))
    const tracked = changedTracked.filter((file) => {
      if (!isThere(path.join(dir, file))) return true
      if (!keptOut(dir, file)) return true
      skipped.push(file)
      return false
    })
    const others = pathsOf(run(dir, ['ls-files', '--others', '--exclude-standard', '-z'], { env }))
    const fresh = others.filter((file) => {
      if (!file.endsWith('/') && !keptOut(dir, file)) return true
      skipped.push(file)
      return false
    })
    if (fresh.length > MAX_FILES) throw new Error(fresh.length + ' new files: too many to back up')
    const names = [...tracked, ...fresh]
    const bytes = names.reduce((sum, file) => sum + sizeOf(path.join(dir, file)), 0)
    if (bytes > MAX_TOTAL) throw new Error(Math.round(bytes / 1024 / 1024) + ' MB of changed files: too much to back up')
    if (names.length > 0) run(dir, ['update-index', '--add', '--remove', '-z', '--stdin'], { env, input: names.join('\0') + '\0' })
    // What the session had staged is in the copied index too.
    for (const file of pathsOf(run(dir, ['diff-index', '--cached', '--name-only', '-z', 'HEAD'], { env }))) {
      if (!looksSecret(file) && !(isThere(path.join(dir, file)) && keptOut(dir, file))) continue
      const entry = run(dir, ['ls-tree', '-z', 'HEAD', '--', file]).split('\0')[0]
      const found = /^(\d+) \w+ ([0-9a-f]+)\t/.exec(entry)
      run(dir, found ? ['update-index', '--add', '--cacheinfo', found[1] + ',' + found[2] + ',' + file] : ['update-index', '--force-remove', '--', file], { env })
      if (!skipped.includes(file)) skipped.push(file)
    }
    const tree = run(dir, ['write-tree'], { env }).trim()
    const unpushed = run(dir, ['rev-list', '--max-count=200', 'HEAD', '--not', '--remotes']).split('\n').filter(Boolean)
    const result = { path: dir, branch, ref, base, tree, skipped: skipped.slice(0, 50) }
    if (tree === run(dir, ['rev-parse', 'HEAD^{tree}']).trim() && unpushed.length === 0) return { ...result, sha: null, files: 0, changed: false }
    if (last && last.ref === ref && last.sha && last.tree === tree && last.base === base) return { ...result, sha: last.sha, files: last.files, changed: false }
    for (const commit of unpushed) {
      const held = pathsOf(run(dir, ['diff-tree', '-r', '--root', '--no-commit-id', '--name-only', '-z', '--diff-filter=d', commit])).find(looksSecret)
      if (held) throw new Error('A commit that is not pushed yet holds ' + held + ', which looks like a secret')
    }
    const files = pathsOf(run(dir, ['diff-tree', '-r', '--name-only', '-z', 'HEAD', tree])).length
    const sha = run(dir, ['commit-tree', tree, '-p', base, '-m', 'Work in progress, kept by Software Factory'], { env }).trim()
    run(dir, ['push', '--no-verify', '--quiet', '--no-follow-tags', '--recurse-submodules=no', 'origin', '+' + sha + ':' + ref])
    return { ...result, sha, files, changed: true }
  } finally {
    for (const file of [index, index + '.lock']) { try { fs.unlinkSync(file) } catch {} }
  }
}

const madeSince = (dir, since) => {
  const listing = git(dir, 'worktree', 'list', '--porcelain') || ''
  return listing.split('\n\n').flatMap((block) => {
    const tree = (block.match(/^worktree (.+)$/m) || [])[1]
    const branch = (block.match(/^branch refs\/heads\/(.+)$/m) || [])[1]
    if (!tree || !branch || DEFAULT.has(branch) || !fs.existsSync(tree)) return []
    const gitDir = git(tree, 'rev-parse', '--absolute-git-dir')
    try { return fs.statSync(path.join(gitDir, 'commondir')).mtimeMs >= since ? [{ tree, branch }] : [] } catch { return [] }
  })
}

const slug = (text) => text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80) || 'work'
const placesOf = (target) => {
  if (target.branch) {
    INPUT.repo = target.repo
    const found = worktrees().find((tree) => tree.branch === target.branch)
    return found ? [{ dir: found.path, ref: target.ref }] : []
  }
  if (!fs.existsSync(target.path)) return []
  const top = run(target.path, ['rev-parse', '--show-toplevel']).trim()
  const branch = git(top, 'symbolic-ref', '--quiet', '--short', 'HEAD')
  // A linked worktree belongs to the run. The clone itself is the user's own folder, unless a pull request has its session there.
  const isClone = git(top, 'rev-parse', '--absolute-git-dir') === fs.realpathSync(path.resolve(top, git(top, 'rev-parse', '--git-common-dir')))
  const isOfPr = target.ref.startsWith(INPUT.prefix + '/pr-')
  if (branch ? !DEFAULT.has(branch) && (isOfPr || !isClone) : !isClone) return [{ dir: top, ref: target.ref }]
  return madeSince(top, Date.parse(target.since) - 5000).map(({ tree, branch }) => ({ dir: tree, ref: INPUT.prefix + '/' + slug(branch) + '/' + slug(target.session) }))
}

const saved = [], failed = [], seen = new Set()
for (const target of INPUT.targets) {
  let places = []
  try { places = placesOf(target) } catch (error) { failed.push({ repo: target.repo, path: target.path || target.branch, why: why(error) }) }
  for (const { dir, ref } of places) {
    if (seen.has(dir)) continue
    seen.add(dir)
    try { saved.push({ ...snapshot(dir, ref, INPUT.last[dir]), session: target.session, repo: target.repo }) } catch (error) { failed.push({ repo: target.repo, path: dir, why: why(error) }) }
  }
}
finish({ saved, failed })
`

export const DELETE_SCRIPT = String.raw`${COMMON}${PUSH_SAFELY}
const root = roots.find(matchesRepo)
if (!root) { finish({ error: 'No clone of ' + INPUT.repo + ' on this machine' }); process.exit(0) }
const deleted = [], failed = []
for (const ref of INPUT.refs) {
  if (!WIP.test(ref)) continue
  try { run(root, ['push', '--no-verify', '--quiet', 'origin', '--delete', ref]); deleted.push(ref) }
  catch (error) { /remote ref does not exist/.test(String(error.stderr)) ? deleted.push(ref) : failed.push(ref) }
}
finish({ deleted, failed })
`

// Puts a branch, and the work in progress kept for it, into a worktree of a machine that does not have it yet.
export const RESTORE_SCRIPT = String.raw`${COMMON}${PUSH_SAFELY}
const stop = (error) => { finish({ error }); process.exit(0) }
const root = roots.find(matchesRepo)
if (!root) stop('No clone of ' + INPUT.repo + ' on this machine')
if (INPUT.ref && !WIP.test(INPUT.ref)) stop('Not a backup name')
const isIn = (older, newer) => { try { run(root, ['merge-base', '--is-ancestor', older, newer]); return true } catch { return false } }
try {
  // A worktree whose folder is gone still holds its branch.
  git(root, 'worktree', 'prune')
  let pushed = null, backup = null
  try { run(root, ['fetch', '--quiet', 'origin', '+refs/heads/' + INPUT.branch + ':refs/remotes/origin/' + INPUT.branch]); pushed = run(root, ['rev-parse', 'refs/remotes/origin/' + INPUT.branch]).trim() } catch (error) { if (!INPUT.ref) throw error }
  if (INPUT.ref) {
    try { run(root, ['fetch', '--quiet', 'origin', INPUT.ref]); backup = run(root, ['rev-parse', 'FETCH_HEAD']).trim() } catch (error) { if (!pushed) throw error }
  }
  const base = backup ? run(root, ['rev-parse', backup + '^']).trim() : null
  // Somebody pushed after the backup was made: the branch wins, and the backup stays where it is.
  const useBackup = backup !== null && (pushed === null || base === pushed || isIn(pushed, base))
  const head = useBackup ? base : pushed
  const existing = worktrees().find((tree) => tree.branch === INPUT.branch)
  let target = existing ? existing.path : path.resolve(home, INPUT.folder)
  if (existing) {
    if ((run(target, ['status', '--porcelain']).trim())) stop('There is already unfinished work for ' + INPUT.branch + ' in ' + target + ' on this machine')
    if (!isIn(existing.headSha, head)) stop('The worktree ' + target + ' on this machine has commits that are not pushed')
    run(target, ['reset', '--quiet', '--hard', head])
  } else {
    const local = git(root, 'rev-parse', '--verify', '--quiet', 'refs/heads/' + INPUT.branch)
    if (local && !isIn(local, head)) stop('The branch ' + INPUT.branch + ' on this machine has commits that are not pushed')
    if (fs.existsSync(target) && fs.readdirSync(target).length > 0) target = target + '-' + Date.now().toString(36)
    fs.mkdirSync(path.dirname(target), { recursive: true })
    run(root, ['worktree', 'add', '--quiet', '-B', INPUT.branch, target, head])
  }
  let files = 0
  if (useBackup) {
    files = pathsOf(run(target, ['diff-tree', '-r', '--name-only', '-z', base, backup])).length
    run(target, ['read-tree', '-u', '--reset', backup])
    run(target, ['reset', '--quiet'])
  }
  finish({ path: target, head, from: useBackup ? 'backup' : 'branch', files, newer: backup !== null && !useBackup })
} catch (error) { finish({ error: why(error) }) }
`

export const PUSHED_SCRIPT = String.raw`${COMMON}${PUSH_SAFELY}
const root = roots.find(matchesRepo)
if (!root) { finish({ error: 'No clone of ' + INPUT.repo + ' on this machine' }); process.exit(0) }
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
