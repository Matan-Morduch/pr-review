// Runs on the PR's machine. Checks the merge Claude prepared and, only when asked, commits exactly that tree and pushes it.
// No hook runs for `commit-tree`: that is the one thing the reviewer chose to skip. The push is a plain one, refused when the branch moved.
export const HOOK_COMMIT_SCRIPT = String.raw`
const { execFileSync } = require('child_process')
const finish = (result) => process.stdout.write('\n@@RESULT@@' + JSON.stringify(result))
const run = (args) => execFileSync('git', ['-C', INPUT.cwd, ...args], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, timeout: 180000, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } }).trim()
const ok = (args) => { try { run(args); return true } catch { return false } }
const lines = (value) => value.split('\n').filter(Boolean)
const stop = (why) => { throw { stopWhy: why } }
const why = (error) => String((error && (error.stderr || error.message)) || error).trim().split('\n').filter(Boolean).slice(-2).join(' ').slice(0, 300)
const main = () => {
  const remoteBranch = 'refs/remotes/origin/' + INPUT.branch
  const remoteBase = 'refs/remotes/origin/' + INPUT.baseRef
  run(['fetch', '--quiet', 'origin', '+refs/heads/' + INPUT.branch + ':' + remoteBranch, '+refs/heads/' + INPUT.baseRef + ':' + remoteBase])
  if (run(['rev-parse', remoteBranch]) !== INPUT.head) stop('The branch moved on GitHub after Claude tried the merge. Try again, so Claude merges onto the new commits.')
  if (!ok(['cat-file', '-e', INPUT.tree + '^{tree}'])) stop('The merge Claude prepared is no longer on the machine. Try again.')
  if (!ok(['merge-base', '--is-ancestor', INPUT.base, remoteBase])) stop('The commit Claude merged in is not on ' + INPUT.baseRef + '.')
  const own = new Set(lines(run(['diff', '--name-only', run(['merge-base', INPUT.head, INPUT.base]), INPUT.head])))
  const merged = lines(run(['diff', '--name-only', INPUT.base, INPUT.tree]))
  const foreign = merged.filter((file) => !own.has(file))
  if (foreign.length) stop('The merged code differs from ' + INPUT.baseRef + ' in files this PR does not change: ' + foreign.slice(0, 5).join(', ') + '.')
  const touched = INPUT.paths.filter((file) => !ok(['diff', '--quiet', INPUT.base, INPUT.tree, '--', file]))
  if (touched.length) stop('The hook fails on files this merge changes: ' + touched.slice(0, 5).join(', ') + '. That needs a fix, not a skip.')
  if (merged.length && ok(['grep', '-q', '-E', '^(<<<<<<<|>>>>>>>) ', INPUT.tree, '--', ...merged])) stop('The merge Claude prepared still has conflict markers.')
  if (!INPUT.commit) return { ok: true }
  const commit = run(['commit-tree', INPUT.tree, '-p', INPUT.head, '-p', INPUT.base, '-m', INPUT.message])
  run(['push', '--quiet', 'origin', commit + ':refs/heads/' + INPUT.branch])
  const read = (args) => { try { return run(args) } catch { return null } }
  const untouched = read(['rev-parse', 'HEAD']) === INPUT.head && read(['symbolic-ref', '--quiet', 'HEAD']) === 'refs/heads/' + INPUT.branch && read(['status', '--porcelain', '--untracked-files=no']) === ''
  return { ok: true, commit, moved: untouched && ok(['merge', '--ff-only', '--quiet', commit]) }
}
try { finish(main()) } catch (error) { finish({ ok: false, why: error && error.stopWhy ? error.stopWhy : why(error) }) }
`
