import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

// On 17 Dec 2026 a meter in item.css reused .sf-bar and turned the top bar into a block: the search box lost its place on the right.
const SHELL = ['sf-app', 'sf-bar', 'sf-side', 'sf-main', 'sf-open']
const SRC = path.resolve(import.meta.dirname, '../..')
const files = readdirSync(SRC, { recursive: true, encoding: 'utf8' })
  .map((file) => file.replaceAll(path.sep, '/'))
  .filter((file) => /\.(css|tsx)$/.test(file) && !file.startsWith('factory/shell/'))
const read = (file: string) => readFileSync(path.join(SRC, file), 'utf8')

const bareRules = (css: string, names: readonly string[]) =>
  [...css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{/g)]
    .flatMap(([, selectors]) => selectors.split(','))
    .map((selector) => selector.trim())
    .filter((selector) => names.some((name) => selector === `.${name}`))

const classUses = (tsx: string, names: readonly string[]) =>
  [...tsx.matchAll(/className=(?:\{`|["'`])([^"'`}]*)/g)].flatMap(([, value]) => value.split(/\s+/)).filter((name) => names.includes(name))

describe('the classes of the shell belong to the shell', () => {
  it('no other stylesheet restyles them on their own', () => {
    expect(files.filter((file) => file.endsWith('.css')).flatMap((file) => bareRules(read(file), SHELL).map((rule) => `${file}: ${rule}`))).toEqual([])
  })

  it('no other component puts them on its own elements', () => {
    expect(files.filter((file) => file.endsWith('.tsx')).flatMap((file) => classUses(read(file), SHELL).map((name) => `${file}: ${name}`))).toEqual([])
  })

  it('finds a bare rule and leaves qualified ones alone', () => {
    expect(bareRules('.sf-bar { display: block } .sf-main:has(> .x) { a: b } .x, .sf-bar{ } .sf-bar-x { }', SHELL)).toEqual(['.sf-bar', '.sf-bar'])
    expect(classUses('<span className="sf-bar" /><i className={`sf-open x`} /><b className="sf-bar-x" />', SHELL)).toEqual(['sf-bar', 'sf-open'])
  })
})
