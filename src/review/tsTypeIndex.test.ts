import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import type { TypeImpl, TypeUse } from '../api'

const require = createRequire(import.meta.url)
const ts = require('typescript-api')
const { indexTypeScript, typescriptGroups } = require('../../tools/typeindex/ts.cjs') as {
  indexTypeScript: (input: { root: string; files: string[]; typescriptFor: (dir: string) => unknown }) => { uses: TypeUse[]; impls: TypeImpl[]; errors: string[] }
  typescriptGroups: (root: string, files: string[]) => Map<string, string[]>
}

const roots: string[] = []
afterAll(() => roots.forEach((root) => rmSync(root, { recursive: true, force: true })))

const repo = (files: Record<string, string>) => {
  const root = mkdtempSync(path.join(tmpdir(), 'ts-index-'))
  roots.push(root)
  for (const [file, text] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true })
    writeFileSync(path.join(root, file), text)
  }
  return root
}

const TSCONFIG = JSON.stringify({ compilerOptions: { strict: true, jsx: 'react-jsx', module: 'esnext', moduleResolution: 'bundler', target: 'es2022' } })

const indexOf = (files: Record<string, string>, changed: string[]) => indexTypeScript({ root: repo({ 'tsconfig.json': TSCONFIG, ...files }), files: changed, typescriptFor: () => ts })

const usesAt = (uses: TypeUse[], file: string, line: number, name: string) => uses.filter((use) => use.file === file && use.line === line && use.name === name)
const useAt = (uses: TypeUse[], file: string, line: number, name: string) => {
  const found = usesAt(uses, file, line, name)
  expect(found, `${name} at ${file}:${line}`).toHaveLength(1)
  return found[0]
}

describe('indexTypeScript', () => {
  it('follows a cross-file import to the declaration, also from the import line', () => {
    const { uses, errors } = indexOf({ 'a.ts': 'export function greet(name: string) {\n  return name\n}\n', 'b.ts': "import { greet } from './a'\n\nexport const hello = greet('x')\n" }, ['b.ts'])
    expect(errors).toEqual([])
    expect(useAt(uses, 'b.ts', 3, 'greet')).toMatchObject({ col: 22, kind: 'func', defFile: 'a.ts', defLine: 1 })
    expect(useAt(uses, 'b.ts', 1, 'greet')).toMatchObject({ defFile: 'a.ts', defLine: 1 })
  })

  it('goes through re-exports and export * to the real declaration', () => {
    const { uses } = indexOf(
      {
        'lib/a.ts': 'export const LIMIT = 3\n',
        'lib/c.ts': '\nexport type Mode = "a" | "b"\n',
        'lib/index.ts': "export { LIMIT as MAX } from './a'\nexport * from './c'\n",
        'b.ts': "import { MAX, type Mode } from './lib'\nexport const m: Mode = 'a'\nexport const n = MAX\n",
      },
      ['b.ts'],
    )
    expect(useAt(uses, 'b.ts', 3, 'MAX')).toMatchObject({ kind: 'const', defFile: 'lib/a.ts', defLine: 1 })
    expect(useAt(uses, 'b.ts', 2, 'Mode')).toMatchObject({ kind: 'type', defFile: 'lib/c.ts', defLine: 2 })
  })

  it('finds default exports, named or exported by name', () => {
    const { uses } = indexOf(
      {
        'Button.ts': '\nexport default function Button() {\n  return 1\n}\n',
        'Panel.ts': 'const Panel = () => 2\nexport default Panel\n',
        'use.ts': "import Button from './Button'\nimport Shown from './Panel'\nexport const both = [Button(), Shown()]\n",
      },
      ['use.ts'],
    )
    expect(useAt(uses, 'use.ts', 3, 'Button')).toMatchObject({ kind: 'func', defFile: 'Button.ts', defLine: 2 })
    expect(useAt(uses, 'use.ts', 3, 'Shown')).toMatchObject({ kind: 'func', defFile: 'Panel.ts', defLine: 1 })
  })

  it('reports a class member that implements an interface member, and calls through the interface', () => {
    const files = {
      'store.ts': 'export interface Store {\n  load(id: string): number\n  name: string\n}\n',
      'memory.ts': "import type { Store } from './store'\n\nexport class Memory implements Store {\n  name = 'memory'\n  load(id: string) {\n    return id.length\n  }\n}\n",
      'caller.ts': "import type { Store } from './store'\nimport { Memory } from './memory'\nexport const read = (store: Store) => store.load('a')\nexport const direct = new Memory().load('b')\n",
    }
    const { uses, impls } = indexOf(files, ['memory.ts', 'caller.ts'])
    expect(impls).toEqual(
      expect.arrayContaining([
        { file: 'memory.ts', line: 5, name: 'load', recv: 'Memory', iface: 'Store', ifaceFile: 'store.ts', ifaceLine: 2 },
        { file: 'memory.ts', line: 4, name: 'name', recv: 'Memory', iface: 'Store', ifaceFile: 'store.ts', ifaceLine: 3 },
        { file: 'memory.ts', line: 3, name: 'Memory', recv: 'Memory', iface: 'Store', ifaceFile: 'store.ts', ifaceLine: 1, kind: 'type', methods: 2 },
      ]),
    )
    expect(useAt(uses, 'caller.ts', 3, 'load')).toMatchObject({ kind: 'method', recv: 'Store', defFile: 'store.ts', defLine: 2 })
    expect(useAt(uses, 'caller.ts', 4, 'load')).toMatchObject({ kind: 'method', recv: 'Memory', defFile: 'memory.ts', defLine: 5 })
  })

  it('reports implementations only in the changed files', () => {
    const { impls } = indexOf(
      {
        'store.ts': 'export interface Store {\n  load(): number\n}\n',
        'memory.ts': "import type { Store } from './store'\nexport class Memory implements Store {\n  load() {\n    return 1\n  }\n}\n",
      },
      ['store.ts'],
    )
    expect(impls).toEqual([])
  })

  it('also lists calls through the interface in unchanged files of the program', () => {
    const { uses } = indexOf(
      {
        'store.ts': "export interface Store {\n  load(): number\n}\nexport const useStore = (store: Store) => store.load()\n",
        'memory.ts': "import { type Store, useStore } from './store'\nexport class Memory implements Store {\n  load() {\n    return 1\n  }\n}\nexport const value = useStore(new Memory())\n",
      },
      ['memory.ts'],
    )
    expect(useAt(uses, 'store.ts', 4, 'load')).toMatchObject({ defFile: 'store.ts', defLine: 2 })
  })

  it('resolves JSX components and their props, not intrinsic elements', () => {
    const { uses } = indexOf(
      {
        'Card.tsx': 'export interface CardProps {\n  title: string\n}\nexport const Card = (props: CardProps) => <div>{props.title}</div>\n',
        'App.tsx': "import { Card } from './Card'\n\nexport const App = () => (\n  <section>\n    <Card title=\"x\" />\n  </section>\n)\n",
      },
      ['App.tsx'],
    )
    expect(useAt(uses, 'App.tsx', 5, 'Card')).toMatchObject({ kind: 'func', defFile: 'Card.tsx', defLine: 4 })
    expect(useAt(uses, 'App.tsx', 5, 'title')).toMatchObject({ kind: 'field', defFile: 'Card.tsx', defLine: 2 })
    expect(usesAt(uses, 'App.tsx', 4, 'section')).toEqual([])
  })

  it('resolves type-only imports', () => {
    const { uses } = indexOf(
      { 'types.ts': '\n\nexport type Money = { cents: number }\n', 'pay.ts': "import type { Money } from './types'\nexport const pay = (amount: Money) => amount.cents\n" },
      ['pay.ts'],
    )
    expect(useAt(uses, 'pay.ts', 2, 'Money')).toMatchObject({ kind: 'type', defFile: 'types.ts', defLine: 3 })
    expect(useAt(uses, 'pay.ts', 2, 'cents')).toMatchObject({ kind: 'field', defFile: 'types.ts', defLine: 3 })
  })

  it('does not point a shadowing local at the import it hides', () => {
    const { uses } = indexOf(
      {
        'a.ts': 'export const total = 1\n',
        'b.ts': "import { total } from './a'\nexport function sum(values: number[]) {\n  const total = values.length\n  return total\n}\nexport const outer = total\n",
      },
      ['b.ts'],
    )
    expect(usesAt(uses, 'b.ts', 4, 'total')).toEqual([])
    expect(usesAt(uses, 'b.ts', 4, 'values')).toEqual([])
    expect(useAt(uses, 'b.ts', 6, 'total')).toMatchObject({ defFile: 'a.ts', defLine: 1 })
  })

  it('leaves out declarations in node_modules, like the standard library in Go', () => {
    const { uses } = indexOf(
      {
        'node_modules/lib/package.json': '{"name":"lib","types":"index.d.ts"}',
        'node_modules/lib/index.d.ts': 'export declare function outside(): void\n',
        'b.ts': "import { outside } from 'lib'\nexport const run = () => [outside(), [1].map(String)]\n",
      },
      ['b.ts'],
    )
    expect(uses.filter((use) => use.file === 'b.ts')).toEqual([])
  })

  it('uses the nearest tsconfig, with its path aliases', () => {
    const root = repo({
      'packages/app/tsconfig.json': JSON.stringify({ compilerOptions: { strict: true, baseUrl: '.', paths: { '~/*': ['./src/*'] } }, include: ['src'] }),
      'packages/app/src/money.ts': 'export const cents = 100\n',
      'packages/app/src/pay.ts': "import { cents } from '~/money'\nexport const price = cents * 2\n",
    })
    const { uses } = indexTypeScript({ root, files: ['packages/app/src/pay.ts'], typescriptFor: () => ts })
    expect(useAt(uses, 'packages/app/src/pay.ts', 2, 'cents')).toMatchObject({ defFile: 'packages/app/src/money.ts', defLine: 1 })
  })

  it('groups the changed files by their nearest tsconfig', () => {
    const root = repo({
      'tsconfig.json': TSCONFIG,
      'packages/app/tsconfig.json': TSCONFIG,
      'packages/app/src/a.ts': '',
      'packages/app/b.ts': '',
      'scripts/c.ts': '',
    })
    const groups = typescriptGroups(root, ['packages/app/src/a.ts', 'packages/app/b.ts', 'scripts/c.ts'])
    expect([...groups.entries()].map(([config, files]) => [path.relative(root, config), files])).toEqual([
      ['packages/app/tsconfig.json', ['packages/app/src/a.ts', 'packages/app/b.ts']],
      ['tsconfig.json', ['scripts/c.ts']],
    ])
  })

  it('resolves methods called on a class instance and object members', () => {
    const { uses } = indexOf(
      {
        'api.ts': "export const api = {\n  base: '/v1',\n  get(path: string) {\n    return path\n  },\n}\n",
        'use.ts': "import { api } from './api'\nexport const url = api.get(api.base)\n",
      },
      ['use.ts'],
    )
    expect(useAt(uses, 'use.ts', 2, 'get')).toMatchObject({ kind: 'method', recv: 'api', defFile: 'api.ts', defLine: 3 })
    expect(useAt(uses, 'use.ts', 2, 'base')).toMatchObject({ kind: 'field', defFile: 'api.ts', defLine: 2 })
  })
})
