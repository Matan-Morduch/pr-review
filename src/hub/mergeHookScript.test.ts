import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { HOOK_COMMIT_SCRIPT } from './mergeHookScript'

const env = { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@x', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@x', GIT_CONFIG_NOSYSTEM: '1', HOME: tmpdir() }
const git = (cwd: string, ...args: string[]) => execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf8', env, stdio: ['ignore', 'pipe', 'pipe'] }).trim()
const write = (file: string, text: string) => {
  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(file, text)
}
const runScript = (input: Record<string, unknown>) => {
  const out = execFileSync('node', ['-'], { input: `const INPUT = ${JSON.stringify(input)};\n${HOOK_COMMIT_SCRIPT}`, encoding: 'utf8', env })
  return JSON.parse(out.slice(out.lastIndexOf('\n@@RESULT@@') + '\n@@RESULT@@'.length)) as { ok: boolean; why?: string; commit?: string; moved?: boolean }
}

let root = ''
let origin = ''
let clone = ''
let prepared: { head: string; base: string; tree: string } = { head: '', base: '', tree: '' }

// master turns a skills folder into a symlink and changes the PR's file; the PR changes pay.go. The merge keeps both.
beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), 'hook-commit-'))
  origin = path.join(root, 'origin')
  git(root, 'init', '-q', '-b', 'master', origin)
  write(path.join(origin, 'pay.go'), 'a\nb\nc\nd\ne\n')
  write(path.join(origin, '.claude/skills/x/SKILL.md'), 'x\n')
  git(origin, 'add', '-A')
  git(origin, 'commit', '-qm', 'first')
  git(origin, 'branch', 'feature')
  git(origin, 'checkout', '-q', 'feature')
  write(path.join(origin, 'pay.go'), 'a\nFEATURE\nc\nd\ne\n')
  git(origin, 'commit', '-qam', 'feature')
  git(origin, 'checkout', '-q', 'master')
  write(path.join(origin, '.agents/skills/x/SKILL.md'), 'x\n')
  git(origin, 'rm', '-rq', '.claude/skills/x')
  mkdirSync(path.join(origin, '.claude/skills'), { recursive: true })
  symlinkSync('../../.agents/skills/x', path.join(origin, '.claude/skills/x'))
  write(path.join(origin, 'pay.go'), 'a\nb\nc\nd\nMASTER\n')
  git(origin, 'add', '-A')
  git(origin, 'commit', '-qm', 'symlink the skills')
  git(origin, 'checkout', '-q', '--detach')
  clone = path.join(root, 'clone')
  execFileSync('git', ['clone', '-q', '-b', 'feature', origin, clone], { env })
  git(clone, 'merge', '--no-commit', '-q', 'origin/master')
  prepared = { head: git(clone, 'rev-parse', 'HEAD'), base: git(clone, 'rev-parse', 'MERGE_HEAD'), tree: git(clone, 'write-tree') }
  git(clone, 'merge', '--abort')
})
afterEach(() => rmSync(root, { recursive: true, force: true }))

const input = (over: Record<string, unknown> = {}) => ({ cwd: clone, branch: 'feature', baseRef: 'master', ...prepared, paths: ['.claude/skills/x/SKILL.md'], message: 'Merge master into feature\n\nwithout hooks', commit: false, ...over })

describe('committing the prepared merge past the hook, on the machine', () => {
  it('checks the merge and changes nothing when only asked to check', () => {
    expect(runScript(input())).toEqual({ ok: true })
    expect(git(origin, 'rev-parse', 'feature')).toBe(prepared.head)
  })

  it('commits exactly the prepared tree on top of both sides, pushes it, and brings the clean checkout along', () => {
    const answer = runScript(input({ commit: true }))
    expect(answer).toMatchObject({ ok: true, moved: true })
    expect(git(origin, 'rev-parse', 'feature')).toBe(answer.commit)
    expect(git(origin, 'rev-parse', 'feature^{tree}')).toBe(prepared.tree)
    expect(git(origin, 'log', '-1', '--format=%P', 'feature')).toBe(`${prepared.head} ${prepared.base}`)
    expect(git(clone, 'rev-parse', 'HEAD')).toBe(answer.commit)
  })

  it('refuses when the branch moved on GitHub since Claude tried', () => {
    git(origin, 'checkout', '-q', 'feature')
    write(path.join(origin, 'other.go'), 'x\n')
    git(origin, 'add', '-A')
    git(origin, 'commit', '-qm', 'more')
    git(origin, 'checkout', '-q', '--detach')
    expect(runScript(input({ commit: true })).why).toMatch(/branch moved/)
  })

  it('refuses when the hook fails on a file the merge changes', () => {
    expect(runScript(input({ paths: ['pay.go'] })).why).toMatch(/files this merge changes: pay.go/)
  })

  it('refuses a merge that differs from the base in files the PR does not change', () => {
    git(clone, 'merge', '--no-commit', '-q', 'origin/master')
    write(path.join(clone, 'README.md'), 'sneaked in\n')
    git(clone, 'add', 'README.md')
    const tree = git(clone, 'write-tree')
    git(clone, 'merge', '--abort')
    expect(runScript(input({ tree })).why).toMatch(/files this PR does not change: README.md/)
  })

  it('refuses a merge that still has conflict markers', () => {
    git(clone, 'merge', '--no-commit', '-q', 'origin/master')
    write(path.join(clone, 'pay.go'), '<<<<<<< HEAD\nMASTER\n=======\nFEATURE\n>>>>>>> origin/master\n')
    git(clone, 'add', 'pay.go')
    const tree = git(clone, 'write-tree')
    git(clone, 'merge', '--abort')
    expect(runScript(input({ tree })).why).toMatch(/conflict markers/)
  })

  it('refuses a tree that is not on the machine', () => {
    expect(runScript(input({ tree: 'f'.repeat(40) })).why).toMatch(/no longer on the machine/)
  })
})
