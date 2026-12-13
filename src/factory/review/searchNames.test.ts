import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { SEARCH_SCRIPT } from '../../../server/searchNames.ts'

let folder = ''
let head = ''
const git = (...args: string[]) => execFileSync('git', ['-C', folder, '-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { encoding: 'utf8' }).trim()
const commit = (files: Record<string, string>) => {
  for (const [name, text] of Object.entries(files)) writeFileSync(path.join(folder, name), text)
  git('add', '-A')
  git('commit', '-qm', 'x')
}
const search = (names: { from: string; to: string }[], over: Record<string, unknown> = {}) => {
  const out = execFileSync(process.execPath, ['-'], { input: `const INPUT = ${JSON.stringify({ path: folder, base: 'master', head, names, ...over })};\n${SEARCH_SCRIPT}`, encoding: 'utf8' })
  return JSON.parse(out.split('@@RESULT@@')[1]) as Record<string, boolean>
}

beforeAll(() => {
  folder = mkdtempSync(path.join(tmpdir(), 'search-'))
  git('init', '-q', '-b', 'master')
  commit({ 'a.go': 'func Reverse() {}\nfunc Keep() {}\nvar Known = 1\n', 'b.tmpl': '{{ .Half }}\n', 'c.go': 'func Half() {}\n' })
  git('update-ref', 'refs/remotes/origin/master', 'HEAD')
  commit({ 'a.go': 'func Undo() {}\nfunc Known() {}\n', 'c.go': 'func Whole() {}\n' })
  head = git('rev-parse', 'HEAD')
})
afterAll(() => rmSync(folder, { recursive: true, force: true }))

describe('the search of the repo behind a rename', () => {
  it('is fine only when the new name is new and the old one is gone everywhere', () =>
    expect(search([{ from: 'Reverse', to: 'Undo' }, { from: 'Keep', to: 'Known' }, { from: 'Half', to: 'Whole' }])).toEqual({ 'Reverse>Undo': true, 'Keep>Known': false, 'Half>Whole': false }))
  it('answers nothing when the commit is not in the checkout', () => expect(search([{ from: 'Reverse', to: 'Undo' }], { head: 'f'.repeat(40) })).toEqual({}))
  it('answers nothing when the base is not known there', () => expect(search([{ from: 'Reverse', to: 'Undo' }], { base: 'other' })).toEqual({}))
})
