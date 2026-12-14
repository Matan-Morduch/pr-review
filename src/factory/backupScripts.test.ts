import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { DELETE_SCRIPT, RESTORE_SCRIPT, SNAPSHOT_SCRIPT } from '../../server/backupScripts'
import { BACKUP_PREFIX, backupRef, SECRET_FILES, type SnapshotAnswer } from './backup'

const SESSION = '11111111-2222-4333-a444-555555555555'
const REF = backupRef('pr-7', SESSION)
let root = ''
const env = () => ({ PATH: process.env.PATH, HOME: root, GIT_AUTHOR_NAME: 'T', GIT_AUTHOR_EMAIL: 't@example.com', GIT_COMMITTER_NAME: 'T', GIT_COMMITTER_EMAIL: 't@example.com' })
const git = (cwd: string, ...args: string[]) => execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf8', env: env() as NodeJS.ProcessEnv, stdio: ['ignore', 'pipe', 'pipe'] }).trim()
const on = <T>(home: string, script: string, input: unknown): T => {
  const out = execFileSync(process.execPath, ['-'], { encoding: 'utf8', input: `const INPUT = ${JSON.stringify(input)};\n${script}`, env: { ...env(), HOME: path.join(root, home) } as NodeJS.ProcessEnv })
  return JSON.parse(out.slice(out.lastIndexOf('\n@@RESULT@@') + '\n@@RESULT@@'.length)) as T
}
const origin = () => path.join(root, 'origin', 'acme', 'app')
const work = () => path.join(root, 'one', 'wt')
const put = (file: string, text: string, at = work()) => {
  mkdirSync(path.dirname(path.join(at, file)), { recursive: true })
  writeFileSync(path.join(at, file), text)
}
const snapshot = (over: Record<string, unknown> = {}, last: Record<string, unknown> = {}) => on<SnapshotAnswer>('one', SNAPSHOT_SCRIPT, { secret: SECRET_FILES, prefix: BACKUP_PREFIX, last, targets: [{ repo: 'acme/app', ref: REF, session: SESSION, path: work(), ...over }] })
const restore = (over: Record<string, unknown> = {}) => on<{ path?: string; from?: string; files?: number; head?: string; newer?: boolean; error?: string }>('two', RESTORE_SCRIPT, { repo: 'acme/app', branch: 'feat', ref: REF, folder: 'wt/app-7', ...over })

beforeEach(() => {
  root = realpathSync(mkdtempSync(path.join(tmpdir(), 'backup-')))
  mkdirSync(origin(), { recursive: true })
  execFileSync('git', ['init', '-q', '-b', 'master', origin()])
  writeFileSync(path.join(origin(), 'a.txt'), 'one\n')
  writeFileSync(path.join(origin(), 'gone.txt'), 'here\n')
  writeFileSync(path.join(origin(), '.gitignore'), 'dist/\n')
  git(origin(), 'add', '-A')
  git(origin(), 'commit', '-qm', 'first')
  git(origin(), 'branch', 'feat')
  for (const home of ['one', 'two']) {
    mkdirSync(path.join(root, home))
    execFileSync('git', ['clone', '-q', origin(), path.join(root, home, 'app')], { stdio: 'ignore' })
  }
  git(path.join(root, 'one', 'app'), 'worktree', 'add', '-q', '-b', 'feat', work(), 'origin/feat')
})
afterEach(() => rmSync(root, { recursive: true, force: true }))

describe('the snapshot of a worktree', () => {
  it('keeps changed, new and deleted files, and leaves the files, the index and the branch alone', () => {
    put('a.txt', 'two\n')
    put('staged.txt', 'staged\n')
    git(work(), 'add', 'staged.txt')
    put('deep/new file.txt', 'new\n')
    put('dist/out.js', 'built\n')
    rmSync(path.join(work(), 'gone.txt'))
    const before = [git(work(), 'status', '--porcelain'), git(work(), 'rev-parse', 'HEAD'), git(work(), 'diff', '--cached')]
    const { saved, failed } = snapshot()
    expect(failed).toEqual([])
    expect(saved[0]).toMatchObject({ path: work(), branch: 'feat', ref: REF, files: 4, changed: true, skipped: [], session: SESSION })
    expect([git(work(), 'status', '--porcelain'), git(work(), 'rev-parse', 'HEAD'), git(work(), 'diff', '--cached')]).toEqual(before)
    expect(git(origin(), 'for-each-ref', '--format=%(refname)').split('\n')).toEqual(['refs/heads/feat', 'refs/heads/master', REF])
    expect(git(origin(), 'ls-tree', '-r', '--name-only', REF).split('\n')).toEqual(['.gitignore', 'a.txt', 'deep/new file.txt', 'staged.txt'])
    expect(git(origin(), 'rev-parse', 'feat')).toBe(before[1])
  })
  it('never sends a file that looks like a secret, also when it was staged', () => {
    put('.env', 'TOKEN=1\n')
    put('deploy/credentials.json', '{}\n')
    put('notes.txt', '-----BEGIN RSA PRIVATE KEY-----\nabc\n')
    git(work(), 'add', '-f', '.env')
    put('a.txt', 'two\n')
    const { saved } = snapshot()
    expect(saved[0].skipped.sort()).toEqual(['.env', 'deploy/credentials.json', 'notes.txt'])
    expect(git(origin(), 'ls-tree', '-r', '--name-only', REF).split('\n')).toEqual(['.gitignore', 'a.txt', 'gone.txt'])
    expect(git(work(), 'diff', '--cached', '--name-only')).toBe('.env')
  })
  it('never sends a staged file that holds a key or is huge, whatever its name', () => {
    put('notes.txt', '-----BEGIN RSA PRIVATE KEY-----\nabc\n')
    put('dump.bin', 'x'.repeat(6 * 1024 * 1024))
    put('a.txt', '-----BEGIN RSA PRIVATE KEY-----\nabc\n')
    git(work(), 'add', 'notes.txt', 'dump.bin', 'a.txt')
    put('b.txt', 'mine\n')
    const staged = git(work(), 'diff', '--cached', '--name-only')
    const { saved } = snapshot()
    expect(saved[0].skipped.sort()).toEqual(['a.txt', 'dump.bin', 'notes.txt'])
    expect(git(origin(), 'ls-tree', '-r', '--name-only', REF).split('\n')).toEqual(['.gitignore', 'a.txt', 'b.txt', 'gone.txt'])
    expect(git(origin(), 'show', `${REF}:a.txt`)).toBe('one')
    expect(git(work(), 'diff', '--cached', '--name-only')).toBe(staged)
  })
  it('refuses new files that are too much together', () => {
    for (let at = 0; at < 12; at += 1) put(`big/${at}.bin`, 'x'.repeat(4.5 * 1024 * 1024))
    const { saved, failed } = snapshot()
    expect(saved).toEqual([])
    expect(failed[0].why).toContain('too much')
  })
  it('pushes its own name only, also when git is set to send tags along', () => {
    git(work(), 'config', 'push.followTags', 'true')
    git(work(), 'tag', '-a', 'v1', '-m', 'mine')
    put('a.txt', 'two\n')
    expect(snapshot().saved[0].changed).toBe(true)
    expect(git(origin(), 'for-each-ref', '--format=%(refname)').split('\n')).toEqual(['refs/heads/feat', 'refs/heads/master', REF])
  })
  it('sends nothing when an unpushed commit holds a secret', () => {
    put('.env', 'TOKEN=1\n')
    git(work(), 'add', '-f', '.env')
    git(work(), 'commit', '-qm', 'oops')
    const { saved, failed } = snapshot()
    expect(saved).toEqual([])
    expect(failed[0].why).toContain('.env')
    expect(git(origin(), 'for-each-ref', '--format=%(refname)')).not.toContain('wip')
  })
  it('pushes nothing when everything is on GitHub, and not twice for the same work', () => {
    expect(snapshot().saved[0]).toMatchObject({ sha: null, changed: false })
    put('a.txt', 'two\n')
    const first = snapshot().saved[0]
    const again = snapshot({}, { [work()]: first }).saved[0]
    expect(again).toMatchObject({ sha: first.sha, changed: false })
  })
  it('in the shared clone takes only the worktrees made since the run started', () => {
    put('a.txt', 'two\n')
    const app = path.join(root, 'one', 'app')
    expect(snapshot({ path: app, since: new Date(Date.now() - 60_000).toISOString() }).saved[0]).toMatchObject({ branch: 'feat', ref: `${BACKUP_PREFIX}/feat/${SESSION}` })
    expect(snapshot({ path: app, since: new Date(Date.now() + 60_000).toISOString() }).saved).toEqual([])
  })
  it('leaves the shared clone alone when somebody works on a branch in it', () => {
    const app = path.join(root, 'one', 'app')
    put('a.txt', 'two\n')
    for (const args of [['checkout', '-q', '-b', 'private'], ['checkout', '-q', '--detach']]) {
      git(app, ...args)
      put('a.txt', 'private\n', app)
      const { saved } = snapshot({ path: app, ref: backupRef('ANCR-1', SESSION), since: new Date(Date.now() - 60_000).toISOString() })
      expect(saved.map((entry) => entry.branch)).toEqual(['feat'])
    }
    git(app, 'checkout', '-q', 'private')
    expect(snapshot({ path: app, since: new Date().toISOString() }).saved[0].branch).toBe('private')
  })
  it('finds a worktree by its branch, and says when a push is refused', () => {
    put('a.txt', 'two\n')
    expect(snapshot({ path: undefined, branch: 'feat' }).saved).toHaveLength(1)
    rmSync(origin(), { recursive: true })
    put('a.txt', 'three\n')
    expect(snapshot().failed).toHaveLength(1)
    expect(git(work(), 'status', '--porcelain')).toContain('a.txt')
  })
})

describe('restoring on another machine', () => {
  it('brings back unpushed commits and unfinished files, as unfinished files', () => {
    put('b.txt', 'commit\n')
    git(work(), 'add', '-A')
    git(work(), 'commit', '-qm', 'not pushed')
    put('a.txt', 'two\n')
    rmSync(path.join(work(), 'gone.txt'))
    snapshot()
    const found = restore()
    expect(found).toMatchObject({ from: 'backup', files: 2, newer: false })
    const there = found.path ?? ''
    expect(git(there, 'log', '--format=%s', '-2').split('\n')).toEqual(['not pushed', 'first'])
    expect(git(there, 'branch', '--show-current')).toBe('feat')
    expect(readFileSync(path.join(there, 'a.txt'), 'utf8')).toBe('two\n')
    expect(existsSync(path.join(there, 'gone.txt'))).toBe(false)
    expect(git(there, 'diff', '--cached', '--name-only')).toBe('')
  })
  it('without a backup restores the pushed branch', () => {
    expect(restore({ ref: null })).toMatchObject({ from: 'branch', files: 0 })
  })
  it('a branch that was pushed later wins over an older backup', () => {
    put('a.txt', 'two\n')
    snapshot()
    git(work(), 'commit', '-qam', 'finished')
    git(work(), 'push', '-q', 'origin', 'feat')
    const found = restore()
    expect(found).toMatchObject({ from: 'branch', newer: true, head: git(work(), 'rev-parse', 'HEAD') })
  })
  it('puts a worktree back in its place when only its folder is gone', () => {
    put('a.txt', 'two\n')
    snapshot()
    rmSync(work(), { recursive: true })
    const found = on<{ path?: string; from?: string }>('one', RESTORE_SCRIPT, { repo: 'acme/app', branch: 'feat', ref: REF, folder: work() })
    expect(found).toMatchObject({ path: work(), from: 'backup' })
    expect(readFileSync(path.join(work(), 'a.txt'), 'utf8')).toBe('two\n')
  })
  it('never overwrites unfinished work that is already on that machine', () => {
    const there = path.join(root, 'two', 'other')
    git(path.join(root, 'two', 'app'), 'worktree', 'add', '-q', '-b', 'feat', there, 'origin/feat')
    put('a.txt', 'mine\n', there)
    expect(restore({ ref: null }).error).toContain('unfinished work')
    expect(readFileSync(path.join(there, 'a.txt'), 'utf8')).toBe('mine\n')
  })
})

it('deletes only backup names', () => {
  put('a.txt', 'two\n')
  snapshot()
  expect(on('one', DELETE_SCRIPT, { repo: 'acme/app', refs: [REF, 'refs/heads/feat'] })).toEqual({ deleted: [REF], failed: [] })
  expect(git(origin(), 'for-each-ref', '--format=%(refname)').split('\n')).toEqual(['refs/heads/feat', 'refs/heads/master'])
})
