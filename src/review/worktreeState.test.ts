import { execFileSync } from 'node:child_process'
import { mkdtempSync, realpathSync, rmSync, unlinkSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { STATE_SCRIPT, type WorktreeState } from '../../server/vm'

let repo = ''
const env = { PATH: process.env.PATH, HOME: tmpdir(), GIT_AUTHOR_NAME: 'T', GIT_AUTHOR_EMAIL: 't@example.com', GIT_COMMITTER_NAME: 'T', GIT_COMMITTER_EMAIL: 't@example.com' } as NodeJS.ProcessEnv
const git = (...args: string[]) => execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8', env, stdio: ['ignore', 'pipe', 'pipe'] })
const check = (): WorktreeState => {
  const out = execFileSync(process.execPath, ['-'], { encoding: 'utf8', input: `const INPUT = ${JSON.stringify({ path: repo })};\n${STATE_SCRIPT}`, env })
  return JSON.parse(out.slice(out.lastIndexOf('\n@@RESULT@@') + '\n@@RESULT@@'.length)) as WorktreeState
}

beforeEach(() => {
  repo = realpathSync(mkdtempSync(path.join(tmpdir(), 'wt-state-')))
  execFileSync('git', ['init', '-q', '-b', 'main', repo])
  for (const name of ['a.go', 'b.go', 'c.go']) writeFileSync(path.join(repo, name), 'one\n')
  git('add', '-A')
  git('commit', '-qm', 'first')
})
afterEach(() => rmSync(repo, { recursive: true, force: true }))

describe('the look at a checkout before a review', () => {
  it('names each file with uncommitted changes and when it was last written', () => {
    writeFileSync(path.join(repo, 'a.go'), 'two\n')
    utimesSync(path.join(repo, 'a.go'), new Date('2026-12-19T18:45:07Z'), new Date('2026-12-19T18:45:07Z'))
    unlinkSync(path.join(repo, 'b.go'))
    writeFileSync(path.join(repo, 'new.go'), 'untracked\n')
    expect(check()).toMatchObject({
      busy: true,
      reason: '2 files have uncommitted changes',
      uncommitted: [
        { path: 'a.go', at: '2026-12-19T18:45:07.000Z' },
        { path: 'b.go', at: null },
      ],
    })
  })

  it('lists no files when the checkout is free or busy for another reason', () => {
    expect(check()).toMatchObject({ busy: false, reason: null, uncommitted: [] })
    writeFileSync(path.join(repo, '.git', 'index.lock'), '')
    expect(check()).toMatchObject({ busy: true, reason: 'git is running there right now', uncommitted: [] })
  })
})
