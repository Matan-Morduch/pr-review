import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import baseline from './baseline.json'
import { offScale } from './offScale'

const SRC = path.resolve(import.meta.dirname, '..')
const files = readdirSync(SRC, { recursive: true, encoding: 'utf8' })
  .map((file) => file.replaceAll(path.sep, '/'))
  .filter((file) => /\.(css|tsx)$/.test(file) && file !== 'ui/tokens.css')

describe('sizes and colours come from src/ui/tokens.css', () => {
  const allowed: Record<string, string[]> = baseline
  const found = new Map(files.map((file) => [file, offScale(readFileSync(path.join(SRC, file), 'utf8'), file.endsWith('.css'))]))

  it('has no new raw size, weight, radius or colour', () => {
    const extra = [...found].flatMap(([file, values]) => {
      const left = [...(allowed[file] ?? [])]
      return values.filter((value) => {
        const at = left.indexOf(value)
        if (at >= 0) left.splice(at, 1)
        return at < 0
      }).map((value) => `${file}: ${value}`)
    })
    expect(extra, 'use a variable of src/ui/tokens.css').toEqual([])
  })

  it('uses only variables that exist', () => {
    const all = files.map((file) => readFileSync(path.join(SRC, file), 'utf8')).join('\n') + readFileSync(path.join(SRC, 'ui/tokens.css'), 'utf8')
    const scripts = readdirSync(SRC, { recursive: true, encoding: 'utf8' }).filter((file) => file.endsWith('.ts')).map((file) => readFileSync(path.join(SRC, file), 'utf8')).join('\n')
    const used = new Set([...all.matchAll(/var\((--[\w-]+)\)/g)].map(([, name]) => name))
    const named = new Set([...(all + scripts).matchAll(/(?<!var\()(?=(--[\w-]*))/g)].map(([, name]) => name))
    expect([...used].filter((name) => !named.has(name))).toEqual([])
  })
})

describe('offScale', () => {
  it('finds raw values and leaves variables alone', () => {
    expect(offScale('.a { padding: 3px var(--sp-8); color: #fff; font-weight: 500; width: 20px } .b { margin: 0 auto; gap: var(--sp-4); font: var(--text-body)/1.3 x }', true)).toEqual(['padding: 3px var(--sp-8)', 'color: #fff', 'font-weight: 500', 'font: var(--text-body)/1.3 x'])
  })
  it('reads styles written in a component', () => {
    expect(offScale("<div style={{ gap: 10, display: 'flex' }} /><i style={{ marginTop: 0 }} />", false)).toEqual(['gap: 10'])
  })
})
