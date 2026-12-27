import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { COMMON } from '../../server/vm.ts'

let home = ''
beforeEach(() => {
  home = realpathSync(mkdtempSync(path.join(tmpdir(), 'repo-folder-')))
})
afterEach(() => rmSync(home, { recursive: true, force: true }))

const clone = (folder: string, repo = 'anchor-g/mono') => {
  const dir = path.join(home, folder)
  mkdirSync(dir, { recursive: true })
  execFileSync('git', ['init', '-q', dir])
  execFileSync('git', ['-C', dir, 'remote', 'add', 'origin', `git@github.com:${repo}.git`])
}
const found = (chosen: string | null = null) => {
  const out = execFileSync(process.execPath, ['-'], { encoding: 'utf8', env: { HOME: home, PATH: process.env.PATH }, input: `const INPUT = { repo: 'anchor-g/mono' };\nconst REPO_FOLDER = ${JSON.stringify(chosen)};\n${COMMON}\nfinish(roots.filter(matchesRepo).map((dir) => path.relative(home, dir)))` })
  return JSON.parse(out.slice(out.lastIndexOf('\n@@RESULT@@') + '\n@@RESULT@@'.length)) as string[]
}

describe('where the code is on a machine', { timeout: 30_000 }, () => {
  it.each(['mono', 'repos/mono', 'repos/anchor/mono', 'code/mono', 'Projects/mono', 'dev/mono', 'src/anchor/mono', 'work/mono', 'Desktop/Projects/Anchor/mono', 'Documents/mono', 'Documents/anchor/mono'])('finds it in ~/%s', (folder) => {
    clone(folder)
    expect(found()).toEqual([folder])
  })

  it('does not search deeper, nor in hidden folders and node_modules', () => {
    clone('Projects/a/b/mono')
    clone('Projects/.cache/mono')
    clone('Projects/node_modules/mono')
    expect(found()).toEqual([])
  })

  it('looks in the other places only when the usual ones have nothing, so a machine that worked before answers the same', () => {
    clone('code/mono')
    clone('Desktop/Projects/Anchor/mono')
    expect(found()).toEqual(['code/mono'])
  })

  it('takes the folder somebody chose first, wherever it is', () => {
    clone('code/mono')
    clone('far/away/from/home/mono')
    expect(found('~/far/away/from/home/mono')[0]).toBe('far/away/from/home/mono')
    expect(found(path.join(home, 'far/away/from/home/mono'))[0]).toBe('far/away/from/home/mono')
  })

  it('a chosen folder with other code is not taken for it', () => {
    clone('Projects/mono')
    clone('else', 'anchor-g/other')
    expect(found('~/else')).toEqual(['Projects/mono'])
  })
})
