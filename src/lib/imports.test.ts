import { describe, expect, it } from 'vitest'
import { parsePatch } from './diff'
import { autoViewed, importLineKeys, isBuilderFile, withKeysViewed } from './imports'

const textsOf = (path: string, patch: string) => {
  const parsed = parsePatch(patch)
  const keys = new Set(importLineKeys(path, parsed))
  return parsed.lines.filter((line) => keys.has(line.key)).map((line) => line.text)
}

describe('import lines', () => {
  it('finds changed lines of a Go import block and nothing else', () => {
    const patch = ['@@ -1,9 +1,11 @@', ' package cost', ' ', ' import (', '+\t"maps"', ' \t"strings"', '+', '+\tmodel "github.com/anchor/model"', '-\t"errors"', ' )', ' ', '+var names = []string{', '+\t"maps",', '+}'].join('\n')
    expect(textsOf('go/a.go', patch)).toEqual(['\t"maps"', '', '\tmodel "github.com/anchor/model"', '\t"errors"'])
  })

  it('finds a Go import block that starts before the hunk and a new whole block', () => {
    expect(textsOf('a.go', ['@@ -4,3 +4,4 @@', ' \t"strings"', '+\t"time"', ' )', ' func a() {}'].join('\n'))).toEqual(['\t"time"'])
    expect(textsOf('a.go', ['@@ -0,0 +1,6 @@', '+package a', '+', '+import (', '+\t"time"', '+)', '+const x = "time"'].join('\n'))).toEqual(['import (', '\t"time"', ')'])
    expect(textsOf('a.go', ['@@ -1,2 +1,3 @@', ' package a', '+import "time"', ' func a() {}'].join('\n'))).toEqual(['import "time"'])
  })

  it('finds single and multi-line script imports', () => {
    const patch = ['@@ -1,6 +1,9 @@', "+import { a } from './a'", "+import './side.css'", ' import {', '+  type Kind,', '   other,', " } from './b'", '+const from = "x"', "+const lazy = import('./c')", ' export const b = 1'].join('\n')
    expect(textsOf('src/a.tsx', patch)).toEqual(["import { a } from './a'", "import './side.css'", '  type Kind,'])
  })

  it('finds members of a script import that opened before the hunk', () => {
    expect(textsOf('a.ts', ['@@ -3,4 +3,5 @@', '   first,', '+  second,', " } from './b'", ' const x = {', '+  third,', ' }'].join('\n'))).toEqual(['  second,'])
  })

  it('leaves other files alone and adds the keys to what is viewed', () => {
    const patch = ['@@ -1,2 +1,3 @@', ' package a', '+import "time"', '+func a() {}'].join('\n')
    expect(importLineKeys('notes.md', parsePatch(patch))).toEqual([])
    const kept = { 'a.go': ['kept'], 'c.go': ['other'] }
    const viewed = withKeysViewed(kept, autoViewed([{ path: 'a.go', patch }, { path: 'b.go', patch: null }], kept, { imports: true, builders: false }))
    expect(viewed['a.go']).toEqual(['kept', ...importLineKeys('a.go', parsePatch(patch))])
    expect(viewed['a.go']).toHaveLength(2)
    expect(viewed['c.go']).toEqual(['other'])
  })

  it('knows builder files by name or folder, code files only', () => {
    expect(['go/x/price-builder.go', 'a/client_builders.ts', 'go/model/builder.go', 'packages/frontend/src/testkit/builders/invoice.ts', 'go/app/app-builders/payment/setup.go'].map(isBuilderFile)).toEqual([true, false, true, true, false])
    expect(['go/x/rebuilder.go', 'docs/service-builder.md', 'go/x/price-builder_test.go', 'go/x/building.go'].map(isBuilderFile)).toEqual([false, false, false, false])
  })

  it('lists every changed line of a builder file, and only when that rule is on', () => {
    const patch = ['@@ -1,2 +1,3 @@', ' package a', '+import "time"', '+func a() {}'].join('\n')
    const files = [{ path: 'x/price-builder.go', patch }, { path: 'x/price.go', patch }]
    const keysOf = (rules: { imports: boolean; builders: boolean }) => Object.fromEntries(Object.entries(autoViewed(files, {}, rules)).map(([path, keys]) => [path, keys.length]))
    expect(keysOf({ imports: false, builders: true })).toEqual({ 'x/price-builder.go': 2 })
    expect(keysOf({ imports: true, builders: false })).toEqual({ 'x/price-builder.go': 1, 'x/price.go': 1 })
    expect(keysOf({ imports: false, builders: false })).toEqual({})
  })
})
