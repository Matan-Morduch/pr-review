import { execFileSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { PUSHED_SCRIPT, RESTORE_SCRIPT } from '../../../server/moveScripts'

let root = ''
const env = () => ({ PATH: process.env.PATH, HOME: root, GIT_AUTHOR_NAME: 'T', GIT_AUTHOR_EMAIL: 't@example.com', GIT_COMMITTER_NAME: 'T', GIT_COMMITTER_EMAIL: 't@example.com' })
const git = (cwd: string, ...args: string[]) => execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf8', env: env() as NodeJS.ProcessEnv, stdio: ['ignore', 'pipe', 'pipe'] }).trim()
const on = <T>(home: string, script: string, input: unknown): T => {
  const out = execFileSync(process.execPath, ['-'], { encoding: 'utf8', input: `const INPUT = ${JSON.stringify(input)};\n${script}`, env: { ...env(), HOME: path.join(root, home) } as NodeJS.ProcessEnv })
  return JSON.parse(out.slice(out.lastIndexOf('\n@@RESULT@@') + '\n@@RESULT@@'.length)) as T
}
const origin = () => path.join(root, 'origin', 'acme', 'app')
const work = () => path.join(root, 'one', 'wt')
const put = (file: string, text: string, at = work()) => writeFileSync(path.join(at, file), text)
const restore = (home = 'two', over: Record<string, unknown> = {}) => on<{ path?: string; head?: string; ahead?: boolean; error?: string }>(home, RESTORE_SCRIPT, { repo: 'acme/app', branch: 'feat', folder: 'wt/app-7', ...over })
const namesOnGithub = () => git(origin(), 'for-each-ref', '--format=%(refname)').split('\n')

let made = ''
// Made once and copied before each test, as git runs seven times here and that is slow on a busy machine.
beforeAll(() => {
  root = realpathSync(mkdtempSync(path.join(tmpdir(), 'move-')))
  made = `${root}-made`
  mkdirSync(origin(), { recursive: true })
  execFileSync('git', ['init', '-q', '-b', 'master', origin()])
  writeFileSync(path.join(origin(), 'a.txt'), 'one\n')
  git(origin(), 'add', '-A')
  git(origin(), 'commit', '-qm', 'first')
  git(origin(), 'branch', 'feat')
  for (const home of ['one', 'two']) {
    mkdirSync(path.join(root, home))
    execFileSync('git', ['clone', '-q', origin(), path.join(root, home, 'app')], { stdio: 'ignore' })
  }
  git(path.join(root, 'one', 'app'), 'worktree', 'add', '-q', '-b', 'feat', work(), 'origin/feat')
  cpSync(root, made, { recursive: true, preserveTimestamps: true })
}, 30_000)
beforeEach(() => {
  rmSync(root, { recursive: true, force: true })
  cpSync(made, root, { recursive: true, preserveTimestamps: true })
})
afterAll(() => {
  rmSync(root, { recursive: true, force: true })
  rmSync(made, { recursive: true, force: true })
})

// Every case runs real git and node processes, which take seconds on a busy machine.
describe('restoring on another machine', { timeout: 30_000 }, () => {
  it('takes what was pushed, and nothing that was not', () => {
    put('b.txt', 'pushed\n')
    git(work(), 'add', '-A')
    git(work(), 'commit', '-qm', 'pushed')
    git(work(), 'push', '-q', 'origin', 'feat')
    git(work(), 'commit', '-q', '--allow-empty', '-m', 'not pushed')
    put('a.txt', 'two\n')
    const found = restore()
    const there = found.path ?? ''
    expect(found).toMatchObject({ ahead: false, head: git(origin(), 'rev-parse', 'feat') })
    expect(git(there, 'log', '--format=%s', '-1')).toBe('pushed')
    expect(git(there, 'branch', '--show-current')).toBe('feat')
    expect(readFileSync(path.join(there, 'a.txt'), 'utf8')).toBe('one\n')
    expect(namesOnGithub()).toEqual(['refs/heads/feat', 'refs/heads/master'])
  })
  it('says why when the branch is not on GitHub', () => {
    const found = restore('two', { branch: 'never-pushed' })
    expect(found.path).toBeUndefined()
    expect(found.error).toContain('never-pushed')
  })
  it('never overwrites work that is already on that machine', () => {
    const there = path.join(root, 'two', 'other')
    git(path.join(root, 'two', 'app'), 'worktree', 'add', '-q', '-b', 'feat', there, 'origin/feat')
    put('a.txt', 'mine\n', there)
    expect(restore().error).toContain('unfinished work')
    expect(readFileSync(path.join(there, 'a.txt'), 'utf8')).toBe('mine\n')
    git(there, 'commit', '-qam', 'mine')
    expect(restore().error).toContain('not pushed')
  })
})

describe('a worktree whose folder is gone, on its own machine', { timeout: 30_000 }, () => {
  it('comes back in its place with the commits that were not pushed', () => {
    put('a.txt', 'two\n')
    git(work(), 'commit', '-qam', 'not pushed')
    const head = git(work(), 'rev-parse', 'HEAD')
    rmSync(work(), { recursive: true })
    expect(restore('one', { folder: work(), keepLocal: true })).toMatchObject({ path: work(), head, ahead: true })
    expect(readFileSync(path.join(work(), 'a.txt'), 'utf8')).toBe('two\n')
    expect(namesOnGithub()).toEqual(['refs/heads/feat', 'refs/heads/master'])
  })
  it('follows GitHub when the branch went on there', () => {
    rmSync(work(), { recursive: true })
    git(origin(), 'checkout', '-q', 'feat')
    git(origin(), 'commit', '-q', '--allow-empty', '-m', 'later')
    expect(restore('one', { folder: work(), keepLocal: true })).toMatchObject({ ahead: false, head: git(origin(), 'rev-parse', 'feat') })
    expect(existsSync(path.join(work(), 'a.txt'))).toBe(true)
  })
})

it('asks GitHub which branches were pushed, and does not call "could not ask" nothing', { timeout: 30_000 }, () => {
  const ask = () => on<{ pushed?: string[]; error?: string }>('two', PUSHED_SCRIPT, { repo: 'acme/app', branches: ['feat', 'never-pushed'] })
  expect(ask()).toEqual({ pushed: ['feat'] })
  rmSync(origin(), { recursive: true })
  expect(ask().pushed).toBeUndefined()
  expect(ask().error).toBeTruthy()
})
