import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { TypeImpl, TypeUse } from '../api'

const hasGo = (() => {
  try {
    execFileSync('go', ['version'], { stdio: 'ignore' })
    return true
  } catch {
    return false
  }
})()

const scratch = realpathSync(mkdtempSync(path.join(tmpdir(), 'go-typeindex-')))
const module = path.join(scratch, 'shapes')
const binary = path.join(scratch, 'typeindex')

const FILES: Record<string, string> = {
  'go.mod': 'module example.com/shapes\n\ngo 1.22\n',
  'store/store.go': [
    'package store',
    '',
    'type Reader interface {',
    '\tRead(id string) (string, error)',
    '}',
    '',
    'type Named interface {',
    '\tName() string',
    '}',
    '',
    'type Empty interface{}',
    '',
  ].join('\n'),
  'db/db.go': [
    'package db',
    '',
    'type ValueReader struct{}',
    '',
    'func (ValueReader) Read(id string) (string, error) { return id, nil }',
    '',
    'type PointerReader struct{}',
    '',
    'func (p *PointerReader) Read(id string) (string, error) { return id, nil }',
    '',
    'func (p *PointerReader) Name() string { return "p" }',
    '',
    'type NotReader struct{}',
    '',
    'func (NotReader) Read(id int) (string, error) { return "", nil }',
    '',
  ].join('\n'),
  'use/use.go': ['package use', '', 'import "example.com/shapes/store"', '', 'func Call(r store.Reader) {', '\tr.Read("x")', '}', ''].join('\n'),
}

interface Output {
  uses: TypeUse[]
  impls: TypeImpl[]
  errors: string[]
}

const index = (files: string[], env: NodeJS.ProcessEnv = {}): Output => {
  const dirs = [...new Set(files.map((file) => path.dirname(file)))]
  return JSON.parse(execFileSync(binary, [...dirs, '--', ...files], { cwd: module, encoding: 'utf8', env: { ...process.env, ...env } })) as Output
}

const pairs = (impls: TypeImpl[], kind: 'type' | 'method') =>
  impls
    .filter((impl) => (impl.kind ?? 'method') === kind)
    .map((impl) => `${impl.recv}${kind === 'method' ? `.${impl.name}` : ''} ${impl.file}:${impl.line} -> ${impl.iface} ${impl.ifaceFile}:${impl.ifaceLine}`)
    .sort()

beforeAll(() => {
  if (!hasGo) return
  for (const [file, text] of Object.entries(FILES)) {
    mkdirSync(path.dirname(path.join(module, file)), { recursive: true })
    writeFileSync(path.join(module, file), text)
  }
  execFileSync('go', ['build', '-o', binary, path.resolve('tools/typeindex/main.go')], { cwd: scratch, stdio: ['ignore', 'ignore', 'pipe'] })
}, 120_000)

afterAll(() => rmSync(scratch, { recursive: true, force: true }))

describe.skipIf(!hasGo)('Go interfaces in the type index', () => {
  it('finds the implementations of an interface the PR changes, in packages the PR does not touch, value and pointer receivers alike', () => {
    const { impls } = index(['store/store.go'])
    expect(pairs(impls, 'type')).toEqual([
      'PointerReader db/db.go:7 -> Named store/store.go:7',
      'PointerReader db/db.go:7 -> Reader store/store.go:3',
      'ValueReader db/db.go:3 -> Reader store/store.go:3',
    ])
    expect(pairs(impls, 'method')).toEqual([
      'PointerReader.Name db/db.go:11 -> Named store/store.go:8',
      'PointerReader.Read db/db.go:9 -> Reader store/store.go:4',
      'ValueReader.Read db/db.go:5 -> Reader store/store.go:4',
    ])
  }, 60_000)

  it('goes up from types and methods the PR changes to the interfaces they satisfy, with the size of each interface', () => {
    const { impls } = index(['db/db.go'])
    expect(pairs(impls, 'type')).toEqual([
      'PointerReader db/db.go:7 -> Named store/store.go:7',
      'PointerReader db/db.go:7 -> Reader store/store.go:3',
      'ValueReader db/db.go:3 -> Reader store/store.go:3',
    ])
    expect(pairs(impls, 'method')).toContain('PointerReader.Read db/db.go:9 -> Reader store/store.go:4')
    expect(impls.find((impl) => impl.kind === 'type' && impl.iface === 'Reader')?.methods).toBe(1)
  }, 60_000)

  it('offers the implementations of an interface method the PR calls through a variable', () => {
    const { impls, uses } = index(['use/use.go'])
    expect(uses).toEqual(expect.arrayContaining([expect.objectContaining({ file: 'use/use.go', line: 6, name: 'Read', defFile: 'store/store.go', defLine: 4 })]))
    expect(pairs(impls, 'method')).toEqual([
      'PointerReader.Read db/db.go:9 -> Reader store/store.go:4',
      'ValueReader.Read db/db.go:5 -> Reader store/store.go:4',
    ])
  }, 60_000)

  it('places declarations of other packages when the machine builds with -trimpath, as dev-vm does', () => {
    const { impls, uses } = index(['use/use.go'], { GOFLAGS: '-trimpath' })
    expect(uses).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ file: 'use/use.go', line: 5, name: 'Reader', defFile: 'store/store.go', defLine: 3 }),
        expect.objectContaining({ file: 'use/use.go', line: 6, name: 'Read', defFile: 'store/store.go', defLine: 4 }),
      ]),
    )
    expect(pairs(impls, 'method')).toEqual([
      'PointerReader.Read db/db.go:9 -> Reader store/store.go:4',
      'ValueReader.Read db/db.go:5 -> Reader store/store.go:4',
    ])
  }, 60_000)
})
