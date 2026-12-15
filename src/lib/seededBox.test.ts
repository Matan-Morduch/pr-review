import { execFileSync } from 'node:child_process'
import { readdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { expect, it } from 'vitest'
import { seededBox, seedOnce } from '../../server/sandbox/seededBox.ts'

const filesUnder = (folder: string): string[] =>
  readdirSync(folder, { withFileTypes: true }).flatMap((entry) => (entry.isDirectory() ? filesUnder(path.join(folder, entry.name)) : [path.join(folder, entry.name)]))
const git = (cwd: string, ...args: string[]) => execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf8', env: { PATH: '/usr/bin:/bin' } }).trim()

// Seeding runs git about 25 times, which takes many seconds on a busy machine.
it('a copy of the seeded sandbox names only its own folder, and its checkouts are its own', { timeout: 60_000 }, () => {
  const template = seedOnce()
  const box = seededBox('copy-')
  const names = (folder: string) => [folder, realpathSync(folder)].flatMap((name) => [name, name.replace(/[^A-Za-z0-9]/g, '-')])
  const mentionsTemplate = filesUnder(box).filter((file) => names(template).some((name) => file.includes(name) || readFileSync(file, 'latin1').includes(name)))
  expect(mentionsTemplate).toEqual([])
  expect(readFileSync(path.join(box, 'data', 'anchor-g__mono__14737.review.json'), 'utf8')).toContain(box)
  expect(readdirSync(path.join(box, 'home', 'dev-vm', '.claude', 'projects')).every((folder) => folder.startsWith(names(box)[1]))).toBe(true)

  const worktree = path.join(box, 'home', 'dev-vm', 'wt', '14737')
  expect(realpathSync(git(worktree, 'rev-parse', '--path-format=absolute', '--git-common-dir'))).toBe(realpathSync(path.join(box, 'home', 'dev-vm', 'mono', '.git')))
  expect(git(worktree, 'status', '--porcelain')).toBe('')
  expect(git(path.join(box, 'home', 'dev-vm', 'mono'), 'remote', 'get-url', 'origin')).toContain(box)

  const other = seededBox('copy-')
  writeFileSync(path.join(box, 'data', 'projects.json'), '{"projects":[]}')
  expect(readFileSync(path.join(other, 'data', 'projects.json'), 'utf8')).not.toBe('{"projects":[]}')
})
