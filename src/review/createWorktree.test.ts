import { execFileSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { CREATE_SCRIPT } from '../../server/vm'

let root = ''
let made = ''
const env = () => ({ PATH: process.env.PATH, HOME: root, GIT_AUTHOR_NAME: 'T', GIT_AUTHOR_EMAIL: 't@example.com', GIT_COMMITTER_NAME: 'T', GIT_COMMITTER_EMAIL: 't@example.com' })
const git = (cwd: string, ...args: string[]) => execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf8', env: env() as NodeJS.ProcessEnv, stdio: ['ignore', 'pipe', 'pipe'] }).trim()
const origin = () => path.join(root, 'origin', 'acme', 'app')
const clone = () => path.join(root, 'home', 'app')
const create = (branch = 'feat') => {
  const out = execFileSync(process.execPath, ['-'], { encoding: 'utf8', input: `const INPUT = ${JSON.stringify({ repo: 'acme/app', branch, number: 7 })};\n${CREATE_SCRIPT}`, env: { ...env(), HOME: path.join(root, 'home') } as NodeJS.ProcessEnv })
  return JSON.parse(out.slice(out.lastIndexOf('\n@@RESULT@@') + '\n@@RESULT@@'.length)) as { path?: string; error?: string }
}

// Like homebox: a shallow clone that fetches only master.
beforeAll(() => {
  root = realpathSync(mkdtempSync(path.join(tmpdir(), 'create-wt-')))
  made = `${root}-made`
  mkdirSync(origin(), { recursive: true })
  execFileSync('git', ['init', '-q', '-b', 'master', origin()])
  writeFileSync(path.join(origin(), 'a.txt'), 'one\n')
  git(origin(), 'add', '-A')
  git(origin(), 'commit', '-qm', 'first')
  git(origin(), 'checkout', '-q', '-b', 'feat')
  writeFileSync(path.join(origin(), 'a.txt'), 'feat\n')
  git(origin(), 'commit', '-qam', 'on feat')
  git(origin(), 'checkout', '-q', 'master')
  mkdirSync(path.join(root, 'home'))
  execFileSync('git', ['clone', '-q', '--depth', '1', '--single-branch', '-b', 'master', `file://${origin()}`, clone()], { stdio: 'ignore' })
  git(clone(), 'remote', 'set-url', 'origin', origin())
  cpSync(root, made, { recursive: true })
}, 30_000)
beforeEach(() => {
  rmSync(root, { recursive: true, force: true })
  cpSync(made, root, { recursive: true })
})
afterAll(() => {
  rmSync(root, { recursive: true, force: true })
  rmSync(made, { recursive: true, force: true })
})

const checkedOut = (found: { path?: string; error?: string }) => {
  expect(found.error).toBeUndefined()
  expect(readFileSync(path.join(found.path ?? '', 'a.txt'), 'utf8')).toBe('feat\n')
  expect(git(found.path ?? '', 'branch', '--show-current')).toBe('feat')
}

describe('a checkout of a PR branch on a shallow single-branch clone', { timeout: 30_000 }, () => {
  it('fetches a branch the clone has never seen', () => {
    checkedOut(create())
  })

  it('uses origin/<branch> when only the remote branch is there', () => {
    git(clone(), 'fetch', '-q', 'origin', 'feat:refs/remotes/origin/feat')
    checkedOut(create())
  })

  it('uses the local branch when there is one', () => {
    git(clone(), 'fetch', '-q', 'origin', 'feat:refs/heads/feat')
    checkedOut(create())
  })

  it('keeps the clone shallow and fetching master only', () => {
    create()
    expect(existsSync(path.join(clone(), '.git', 'shallow'))).toBe(true)
    expect(git(clone(), 'config', '--get-all', 'remote.origin.fetch')).toBe('+refs/heads/master:refs/remotes/origin/master')
  })

  it('says in plain words when the branch is not on GitHub', () => {
    const found = create('never-pushed')
    expect(found.path).toBeUndefined()
    expect(found.error).not.toMatch(/fatal:/)
    expect(found.error).toContain('never-pushed')
  })
})
