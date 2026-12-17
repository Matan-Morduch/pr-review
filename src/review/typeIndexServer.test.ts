import { execFileSync, spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

const scratch = realpathSync(mkdtempSync(path.join(tmpdir(), 'typeindex-server-')))
const home = path.join(scratch, 'home')
const runs: { needTypescript: boolean; bundled: boolean }[] = []
const goEnv = (() => {
  try {
    return { GOCACHE: execFileSync('go', ['env', 'GOCACHE'], { encoding: 'utf8' }).trim(), GOMODCACHE: execFileSync('go', ['env', 'GOMODCACHE'], { encoding: 'utf8' }).trim() }
  } catch {
    return {}
  }
})()

vi.mock('../../server/vm.ts', () => ({
  runRemoteNode: (script: string, input: Record<string, unknown>) =>
    new Promise((resolve, reject) => {
      const child = spawn(process.execPath, ['-'], { env: { ...process.env, ...goEnv, HOME: home }, stdio: ['pipe', 'pipe', 'pipe'] })
      let stdout = ''
      let stderr = ''
      child.stdout.on('data', (chunk) => (stdout += chunk))
      child.stderr.on('data', (chunk) => (stderr += chunk))
      child.on('close', () => {
        const marker = stdout.lastIndexOf('\n@@RESULT@@')
        if (marker === -1) return reject(new Error(stderr || stdout))
        const result = JSON.parse(stdout.slice(marker + '\n@@RESULT@@'.length))
        runs.push({ needTypescript: Boolean(result.needTypescript), bundled: typeof input.typescript === 'string' })
        resolve(result)
      })
      child.stdin.end(`const INPUT = ${JSON.stringify(input)};\n${script}`)
    }),
}))

const write = (root: string, files: Record<string, string>) => {
  for (const [file, text] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true })
    writeFileSync(path.join(root, file), text)
  }
}

const git = (root: string, ...args: string[]) => execFileSync('git', ['-C', root, ...args], { encoding: 'utf8' }).trim()

const hasGo = (() => {
  try {
    execFileSync('go', ['version'], { stdio: 'ignore' })
    return true
  } catch {
    return false
  }
})()

let loadTypeIndex: typeof import('../../server/typeindex.ts').loadTypeIndex
const repo = path.join(scratch, 'repo')
let headSha = ''

beforeAll(async () => {
  process.env.PR_REVIEW_DATA_DIR = path.join(scratch, 'data')
  ;({ loadTypeIndex } = await import('../../server/typeindex.ts'))
  mkdirSync(repo, { recursive: true })
  git(repo, 'init', '-q')
  write(repo, {
    'web/tsconfig.json': JSON.stringify({ compilerOptions: { strict: true, jsx: 'react-jsx', moduleResolution: 'bundler', module: 'esnext' } }),
    'web/store.ts': 'export interface Store {\n  load(): number\n}\n',
    'web/memory.ts': "import type { Store } from './store'\n\nexport class Memory implements Store {\n  load() {\n    return 1\n  }\n}\nexport const read = (store: Store) => store.load()\n",
    'go/go.mod': 'module example.com/demo\n\ngo 1.22\n',
    'go/demo/demo.go': 'package demo\n\nfunc Greet() string { return "hi" }\n\nvar Hello = Greet()\n',
  })
  git(repo, 'add', '-A')
  git(repo, '-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'first')
  headSha = git(repo, 'rev-parse', 'HEAD')
}, 60_000)

afterAll(() => rmSync(scratch, { recursive: true, force: true }))

describe('loadTypeIndex with TypeScript', () => {
  it(
    'sends the compiler API once when the repository has none, then indexes Go and TypeScript in one answer',
    async () => {
      const files = ['web/memory.ts', 'web/store.ts', ...(hasGo ? ['go/demo/demo.go'] : [])]
      const index = await loadTypeIndex({ worktree: repo, headSha, files })
      expect(runs).toEqual([
        { needTypescript: true, bundled: false },
        { needTypescript: false, bundled: true },
      ])
      expect(readdirSync(path.join(home, 'pr-review-tools', 'typeindex')).some((name) => name.startsWith('typescript-6.'))).toBe(true)
      expect(index.uses).toEqual(expect.arrayContaining([expect.objectContaining({ file: 'web/memory.ts', line: 8, name: 'load', defFile: 'web/store.ts', defLine: 2 })]))
      expect(index.impls.filter((impl) => impl.kind !== 'type')).toEqual([{ file: 'web/memory.ts', line: 4, name: 'load', recv: 'Memory', iface: 'Store', ifaceFile: 'web/store.ts', ifaceLine: 2 }])
      expect(index.indexed).toEqual(expect.arrayContaining(['web/memory.ts', 'web/store.ts']))
      if (hasGo) expect(index.uses).toEqual(expect.arrayContaining([expect.objectContaining({ file: 'go/demo/demo.go', name: 'Greet', defFile: 'go/demo/demo.go', defLine: 3 })]))
    },
    180_000,
  )

  it('answers again from the cache, without a second run', async () => {
    const before = runs.length
    const files = ['web/memory.ts', 'web/store.ts', ...(hasGo ? ['go/demo/demo.go'] : [])]
    const index = await loadTypeIndex({ worktree: repo, headSha, files })
    expect(runs.length).toBe(before)
    expect(index.impls.filter((impl) => impl.kind !== 'type')).toHaveLength(1)
  })

  it('keeps a TypeScript-only and a Go-only index apart in the cache', async () => {
    const before = runs.length
    const index = await loadTypeIndex({ worktree: repo, headSha, files: ['web/memory.ts'] })
    expect(runs.length).toBe(before + 1)
    expect(runs[runs.length - 1]).toEqual({ needTypescript: false, bundled: false })
    expect(index.uses.every((use) => use.file === 'web/memory.ts')).toBe(true)
  }, 60_000)
})
