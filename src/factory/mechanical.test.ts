import { describe, expect, it } from 'vitest'
import { parsePatch } from '../lib/diff'
import { changeKeys } from '../lib/viewed'
import { type ChangedFile, type Checks, type Proof, proveStep, readPr, sourceBefore } from './mechanical'
import { tokensOf } from './review/tokens'

// A unified diff of two texts with every line as context, made from the longest common lines.
const patchOf = (before: string, after: string): string => {
  const a = before === '' ? [] : before.split('\n')
  const b = after === '' ? [] : after.split('\n')
  const common: number[][] = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0))
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) common[i][j] = a[i] === b[j] ? common[i + 1][j + 1] + 1 : Math.max(common[i + 1][j], common[i][j + 1])
  const out: string[] = []
  let i = 0
  let j = 0
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) out.push(` ${a[i++]}`) && j++
    else {
      const dels: string[] = []
      const adds: string[] = []
      while ((i < a.length || j < b.length) && !(i < a.length && j < b.length && a[i] === b[j])) {
        if (i < a.length && (j >= b.length || common[i + 1][j] >= common[i][j + 1])) dels.push(`-${a[i++]}`)
        else adds.push(`+${b[j++]}`)
      }
      out.push(...dels, ...adds)
    }
  }
  return `@@ -${a.length === 0 ? 0 : 1},${a.length} +${b.length === 0 ? 0 : 1},${b.length} @@\n${out.join('\n')}`
}

const file = (path: string, before: string, after: string, over: Partial<ChangedFile> = {}): ChangedFile => ({ path, diff: parsePatch(patchOf(before, after)), source: after, ...over })
const all = (files: ChangedFile[]) => Object.fromEntries(files.map((entry) => [entry.path, changeKeys(entry.diff.lines)]))
const prove = (files: ChangedFile[], checks: Checks = {}, only?: string[]): Proof => proveStep(all(only ? files.filter((entry) => only.includes(entry.path)) : files), readPr(files), checks)
const why = (proof: Proof) => (proof.proven ? `PROVEN ${proof.note}` : proof.why)
const searched = (...names: string[]): Checks => ({ names: Object.fromEntries(names.map((name) => [name, true])) })
const go = (body: string) => `package billing\n\n${body}\n`
const goFile = (before: string, after: string, path = 'services/returns/a.go') => file(path, go(before), go(after))
const tsFile = (before: string, after: string, path = 'src/a.ts') => file(path, `${before}\n`, `${after}\n`)

describe('reading the file before the change', () => {
  it('undoes a diff', () => {
    const before = 'a\nb\nc\nd\n'
    const after = 'a\nx\ny\nd\ne\n'
    expect(sourceBefore(parsePatch(patchOf(before, after)), after)).toBe(before)
  })
  it('refuses a source the diff was not made from', () => expect(sourceBefore(parsePatch(patchOf('a\nb', 'a\nc')), 'a\nd')).toBeNull())
  it('works for an added and a removed file', () => {
    expect(sourceBefore(parsePatch(patchOf('', 'a\nb')), 'a\nb')).toBe('')
    expect(sourceBefore(parsePatch(patchOf('a\nb', '')), '')).toBe('a\nb\n')
  })
  it('reads a diff with only some of the file', () => expect(sourceBefore(parsePatch('@@ -3,2 +3,1 @@\n c\n-d'), 'a\nb\nc\ne')).toBe('a\nb\nc\nd\ne'))
})

describe('words of a file', () => {
  const texts = (source: string, language: 'go' | 'script' = 'script') => tokensOf(source, language)?.map((token) => token.text)
  it('keeps strings, templates and regular expressions whole', () => {
    expect(texts("f('a b', /x'y/g)")).toEqual(['f', '(', "'a b'", ',', "/x'y/", 'g', ')'])
    expect(texts('`a ${b} c`')).toEqual(['`a ${', 'b', '} c`'])
    expect(texts('`a ${f({ x: `${y}` })} c`')).toHaveLength(12)
    expect(texts('a / b / c')).toEqual(['a', '/', 'b', '/', 'c'])
    expect(texts('x := `a\n"b`', 'go')).toEqual(['x', ':', '=', '`a\n"b`'])
  })
  it('gives up on what it cannot read', () => {
    expect(texts("<p>don't</p>")).toBeUndefined()
    expect(texts('f(')).toBeUndefined()
    expect(texts("'open")).toBeUndefined()
    expect(texts('(]')).toBeUndefined()
  })
})

describe('a rename', () => {
  it('is proven for a local name changed everywhere in its file', () => {
    expect(prove([goFile('func fee(a Money) Money {\n\ttotal := a.Add(1)\n\treturn total\n}', 'func fee(a Money) Money {\n\tsum := a.Add(1)\n\treturn sum\n}')])).toMatchObject({ proven: true, kind: 'rename', note: 'total → sum' })
    expect(prove([tsFile('const a = (total: number) => total + 1', 'const a = (sum: number) => sum + 1')])).toMatchObject({ proven: true })
  })
  it('of a shared name needs a search of the whole repo', () => {
    const files = [goFile('func reverse(id string) error {\n\treturn nil\n}', 'func undo(id string) error {\n\treturn nil\n}'), goFile('func x() error {\n\treturn reverse("1")\n}', 'func x() error {\n\treturn undo("1")\n}', 'services/returns/b.go')]
    expect(prove(files)).toMatchObject({ proven: false, needs: [{ from: 'reverse', to: 'undo' }] })
    expect(prove(files, searched('reverse>undo'))).toMatchObject({ proven: true })
    expect(prove(files, searched('reverse>undo'), ['services/returns/b.go'])).toMatchObject({ proven: true })
    expect(why(prove(files, { names: { 'reverse>undo': false } }))).toContain('still used somewhere')
  })
  it('of a method is proven with its calls', () => {
    const files = [goFile('func (r Repo) Save(id string) {}\n\nfunc x(r Repo) {\n\tr.Save("1")\n}', 'func (r Repo) Store(id string) {}\n\nfunc x(r Repo) {\n\tr.Store("1")\n}')]
    expect(prove(files, searched('Save>Store'))).toMatchObject({ proven: true })
  })
  it('of a TypeScript import is proven with its declaration', () => {
    const files = [tsFile('export const feeOf = (n: number) => n', 'export const lateFeeOf = (n: number) => n'), tsFile("import { feeOf } from './a'\nexport const x = feeOf(1)", "import { lateFeeOf } from './a'\nexport const x = lateFeeOf(1)", 'src/b.ts')]
    expect(prove(files, searched('feeOf>lateFeeOf'))).toMatchObject({ proven: true })
  })

  const no = (title: string, files: ChangedFile[], reason: string | RegExp, checks: Checks = {}) => it(`is not proven: ${title}`, () => expect(why(prove(files, checks))).toMatch(reason))
  const local = (before: string, after: string) => [tsFile(`const f = (a: number, b: number, total: number) => {\n  ${before}\n}`, `const f = (a: number, b: number, total: number) => {\n  ${after}\n}`)]

  no('swapped arguments', local('return g(a, b)', 'return g(b, a)'), /already a name/)
  no('a call of another function', local('return g(a, b)', 'return h(a, b)'), /not rename where `g` is declared/)
  no('a call of another function, even when the repo was searched', local('return g(a, b)', 'return h(a, b)'), /not rename where/, searched('g>h'))
  no('a changed operator', local('return a + b', 'return a - b'), /became `-`/)
  no('a changed comparison', local('return a < b', 'return a <= b'), /more than its names/)
  no('a changed text', local("return g('paid')", "return g('open')"), /text in the code/)
  no('a changed number', local('return g(1)', 'return g(2)'), /number/)
  no('a changed comment', local('return a // paid', 'return a // open'), /comment/)
  no('true for false', local('return g(true)', 'return g(false)'), /became `false`/)
  no('a keyword for a name', local('return a', 'return null'), /not a rename/)
  no('a split of one word in two marks', local('return a ++b', 'return a + +b'), /spacing/)
  no('two names that become one', [tsFile('const f = () => {\n  const one = 1\n  const two = 2\n  return one + two\n}', 'const f = () => {\n  const sum = 1\n  const sum = 2\n  return sum + sum\n}')], /Two names became/)
  no('a name that becomes two', [tsFile('const f = () => {\n  const one = 1\n  return one + one\n}', 'const f = () => {\n  const a1 = 1\n  return a1 + a2\n}')], /different names/)
  no('a new name that was there before', [tsFile('const f = (amount: number) => {\n  const total = 1\n  return total + amount\n}', 'const f = (amount: number) => {\n  const amount = 1\n  return amount + amount\n}')], /Two names became|already a name/)
  no('only an inner use is renamed, so it reads the outer one', [goFile('func f() {\n\terr := a()\n\tif err := b(); err != nil {\n\t\tuse(err)\n\t}\n}', 'func f() {\n\terr := a()\n\tif err2 := b(); err != nil {\n\t\tuse(err2)\n\t}\n}')], /different names/)
  no('an inner declaration is renamed and its use now reads the outer one', [goFile('func f() {\n\terr := a()\n\tif err := b(); err != nil {\n\t\tlog(1)\n\t}\n\tuse(err)\n}', 'func f() {\n\terr := a()\n\tif inner := b(); inner != nil {\n\t\tlog(1)\n\t}\n\tuse(err)\n}')], /still used/)
  no('a short object key', [tsFile('const f = (total: number) => send({ total })', 'const f = (sum: number) => send({ sum })')], /key of an object/)
  no('an object key', [tsFile('const total = 1\nconst f = () => send({ total: total })', 'const sum = 1\nconst f = () => send({ sum: sum })')], /key of an object/)
  no('a property', [tsFile('const total = 1\nconst f = (x: X) => x.total + total', 'const sum = 1\nconst f = (x: X) => x.sum + sum')], /property/)
  no('a member of an interface', [tsFile('interface X {\n  total: number\n}', 'interface X {\n  sum: number\n}')], /member of a type|not rename where/)
  no('a Go field', [goFile('type X struct {\n\tTotal int\n}', 'type X struct {\n\tSum int\n}')], /field|not rename where/, searched('Total>Sum'))
  no('a Go field key', [goFile('func (x X) Total() {}\n\nvar y = X{Total: 1}', 'func (x X) Sum() {}\n\nvar y = X{Sum: 1}')], /field/, searched('Total>Sum'))
  no('a magic method', [goFile('func (x X) MarshalJSON() {}', 'func (x X) ToJSON() {}')], /other code looks for/, searched('MarshalJSON>ToJSON'))
  no('a test that stops running', [goFile('func TestFee(t *T) {}', 'func CheckFee(t *T) {}')], /whether a test runs/, searched('TestFee>CheckFee'))
  no('an exported name that becomes private', [goFile('func Fee() {}', 'func fee() {}')], /who sees the name/, searched('Fee>fee'))
  no('a builtin', [goFile('func f(a int, b int) int {\n\treturn min(a, b)\n}', 'func f(a int, b int) int {\n\treturn max(a, b)\n}')], /not rename where/)
  no('a file language it cannot read', [file('a.sql', 'select paid from x', 'select open from x')], /not code this check can read/)
  no('a word inside a long text', [goFile('func f() {\n\tq := `\n\tselect paid\n\tfrom x`\n\trun(q)\n}', 'func f() {\n\tq := `\n\tselect open\n\tfrom x`\n\trun(q)\n}')], /text in the code/)
  no('text a person sees', [tsFile('const Paid = 1\nexport const A = () => <b>Paid</b>', 'const Open = 1\nexport const A = () => <b>Open</b>', 'src/a.tsx')], /text a person sees/)
  no('an attribute', [tsFile('const total = 1\nexport const A = () => <B total={total} />', 'const sum = 1\nexport const A = () => <B sum={sum} />', 'src/a.tsx')], /attribute/)
  no('an added line', [tsFile('const f = () => {\n  const one = 1\n  return one\n}', 'const f = () => {\n  const two = 1\n  log(two)\n  return two\n}')], /not added anywhere/)
  no('lines that only moved their spaces', [tsFile('const f = 1', 'const  f = 1')], /Nothing was renamed/)
  no('a file that could not be read', [{ ...tsFile('const a1 = 1', 'const b1 = 1'), source: null }], /could not be read/)
  no('another declaration of the new name', [goFile('func (a A) Save() {}', 'func (a A) Store() {}'), goFile('func x() {}', 'func x() {}\n\nfunc (b B) Store() {}', 'services/returns/b.go')], /added or removed|not added|not removed/, searched('Save>Store'))
  it('is not proven for a file whose new name is also declared new somewhere else', () => {
    const files = [goFile('func (a A) Save() {}', 'func (a A) Store() {}'), goFile('func x() {}', 'func x() {}\n\nfunc (b B) Store() {}', 'services/returns/b.go')]
    expect(why(prove(files, searched('Save>Store'), ['services/returns/a.go']))).toMatch(/more places/)
  })
  no('a name that became something else in another file', [goFile('func (a A) Save() {}\n\nfunc (b B) Save() {}', 'func (a A) Store() {}\n\nfunc (b B) Keep() {}'), goFile('func x(b B) {\n\tb.Save()\n}', 'func x(b B) {\n\tb.Store()\n}', 'services/returns/b.go')], /different names/, searched('Save>Store', 'Save>Keep'))
  no('a name in a file nobody can read', [goFile('func reverse() {}', 'func undo() {}'), file('docs/a.md', 'reverse', 'reverse it')], /can read/, searched('reverse>undo'))
  no('an export list', [tsFile('const total = 1\nexport { total }', 'const sum = 1\nexport { sum }')], /not rename where|not searched/)

  it('is not proven when a step holds only one half of a line', () => {
    const changed = tsFile('const total = 1', 'const sum = 1')
    const added = changed.diff.lines.filter((line) => line.kind === 'add').map((line) => line.key)
    expect(why(proveStep({ [changed.path]: added }, readPr([changed])))).toMatch(/one half/)
  })
  it('looks only at the lines of its step', () => {
    const changed = tsFile('const f = () => {\n  const total = 1\n  return total\n}\n// x\nconst g = () => 1', 'const f = () => {\n  const sum = 1\n  return sum\n}\n// x\nconst g = () => 2')
    const renamed = changed.diff.lines.filter((line) => line.kind !== 'ctx' && /total|sum/.test(line.text)).map((line) => line.key)
    expect(proveStep({ [changed.path]: renamed }, readPr([changed]))).toMatchObject({ proven: true })
    expect(prove([changed])).toMatchObject({ proven: false })
  })
})

describe('a move', () => {
  const block = 'func helper(x int) int {\n\treturn x + 1\n}'
  const move = (text: string, after = text, over: { from?: string; to?: string; fromHead?: string; toHead?: string } = {}) => [
    file(over.from ?? 'billing/return.go', `${over.fromHead ?? 'package billing'}\n\nfunc a() {}\n\n${text}\n`, `${over.fromHead ?? 'package billing'}\n\nfunc a() {}\n`),
    file(over.to ?? 'billing/types.go', `${over.toHead ?? 'package billing'}\n\nfunc b() {}\n`, `${over.toHead ?? 'package billing'}\n\nfunc b() {}\n\n${after}\n`),
  ]
  it('is proven when the same declaration left one file and came to another of the package', () => expect(prove(move(block))).toEqual({ proven: true, kind: 'move', note: 'Moved helper from return.go to types.go' }))
  it('is proven from one side only', () => expect(prove(move(block), {}, ['billing/types.go'])).toMatchObject({ proven: true }))
  it('is proven into a new file with its package and the imports it had', () => {
    const uses = 'func helper(x int) string {\n\treturn fmt.Sprint(x)\n}'
    const files = [file('billing/return.go', `package billing\n\nimport "fmt"\n\nfunc a() { fmt.Println() }\n\n${uses}\n`, 'package billing\n\nimport "fmt"\n\nfunc a() { fmt.Println() }\n'), file('billing/types.go', '', `package billing\n\nimport "fmt"\n\n${uses}\n`)]
    expect(prove(files)).toMatchObject({ proven: true })
  })
  it('is proven for types and constants of a TypeScript file', () => {
    const files = [file('src/a.ts', 'export const a = 1\n\nexport type X = { b: string }\n\nconst LIMIT = 4\n', 'export const a = 1\n'), file('src/types.ts', 'export const z = 1\n', 'export const z = 1\n\nexport type X = { b: string }\n\nconst LIMIT = 4\n')]
    expect(prove(files)).toMatchObject({ proven: true, kind: 'move' })
  })

  const no = (title: string, files: ChangedFile[], reason: RegExp) => it(`is not proven: ${title}`, () => expect(why(prove(files))).toMatch(reason))
  no('one line changed on the way', move(block, block.replace('+ 1', '+ 2')), /not removed anywhere|not added anywhere/)
  no('the indentation changed on the way', move(block, block.replace('\treturn', '\t\treturn')), /not removed anywhere|not added anywhere/)
  no('a copy', [...move(block), file('billing/more.go', 'package billing\n\nfunc c() {}\n', `package billing\n\nfunc c() {}\n\n${block}\n`)], /more than once/)
  no('two statements that changed places', [goFile('func f() {\n\tcharge()\n\tlog()\n\tsend()\n}', 'func f() {\n\tlog()\n\tsend()\n\tcharge()\n}')], /inside other code/)
  no('another Go package', move(block, block, { to: 'ledger/types.go', toHead: 'package ledger' }), /another Go package/)
  no('from product code to test code', move(block, block, { to: 'billing/types_test.go' }), /test code/)
  no('a file only built on some machines', move(block, block, { to: 'billing/types_linux.go' }), /some machines/)
  no('a build condition', move(block, block, { toHead: '//go:build slow\n\npackage billing' }), /some machines/)
  no('an init function', move('func init() {\n\tsetUp()\n}'), /init/)
  no('a value worked out at the start', move('var started = now()'), /worked out when/)
  no('another import under the same name', move('func helper() int {\n\treturn rand.Int()\n}', undefined, { fromHead: 'package billing\n\nimport "crypto/rand"', toHead: 'package billing\n\nimport "math/rand"' }), /may mean something else/)
  no('another import hidden behind a third one', move('func helper() int {\n\treturn rand.Int()\n}', undefined, { fromHead: 'package billing\n\nimport (\n\t"crypto/rand"\n\t"x/rand/util"\n)', toHead: 'package billing\n\nimport (\n\t"math/rand"\n\t"x/rand/util"\n)' }), /may mean something else/)
  no('a line that did not move', [...move(block).slice(0, 1), file('billing/types.go', 'package billing\n\nfunc b() {}\n', `package billing\n\nfunc b() {}\n\n${block}\n\nvar flag = true\n`)], /not removed anywhere/)
  no('a new side-effect import', [move(block)[0], file('billing/types.go', '', `package billing\n\nimport _ "x/driver"\n\n${block}\n`)], /not removed|did not move/)
  no('an import the old file did not have', [move(block)[0], file('billing/types.go', '', `package billing\n\nimport "x/driver"\n\n${block}\n`)], /did not move/)
  no('a TypeScript function that now reads another value', [file('src/a.ts', 'const rate = 1\n\nexport function f() {\n  return rate\n}\n', 'const rate = 1\n'), file('src/b.ts', 'const rate = 2\n', 'const rate = 2\n\nexport function f() {\n  return rate\n}\n')], /`rate` may mean something else/)
  no('a TypeScript constant before its first use', [file('src/a.ts', 'const a = 1\nfunction b() {}\nuse(a)\n', 'function b() {}\nuse(a)\nconst a = 1\n')], /must come before its first use/)
  no('only a part of a function', [file('billing/a.go', go('func f() {\n\tone()\n\ttwo()\n}'), go('func f() {\n\tone()\n}')), file('billing/b.go', go('func g() {\n}'), go('func g() {\n\ttwo()\n}'))], /inside other code/)

  it('of a whole file is proven only for a plain script file in a plain folder', () => {
    const moved = (path: string, previousPath: string, source = "import x from 'lib'\nexport const a = x\n"): ChangedFile[] => [{ path, previousPath, status: 'renamed', diff: { hunks: [], lines: [] }, source }]
    expect(prove(moved('src/new/a.ts', 'src/old/a.ts'))).toMatchObject({ proven: true, kind: 'move' })
    expect(why(prove(moved('src/new/a.ts', 'src/old/a.ts', "import x from './lib'\nexport const a = x\n")))).toMatch(/another file/)
    expect(why(prove(moved('src/new/b.ts', 'src/old/a.ts')))).toMatch(/another name/)
    expect(why(prove(moved('src/pages/new/a.ts', 'src/pages/old/a.ts')))).toMatch(/folder/)
    expect(why(prove(moved('a/x.go', 'b/x.go', 'package x\n')))).toMatch(/package/)
    expect(why(prove([{ path: 'big.json', diff: { hunks: [], lines: [] }, source: '{}' }]))).toMatch(/no lines/)
  })
})

describe('generated code', () => {
  const generated = file('api/x.pb.go', '// Code generated by protoc. DO NOT EDIT.\npackage api\n\nvar a = 1\n', '// Code generated by protoc. DO NOT EDIT.\npackage api\n\nvar a = 2\n')
  it('is only claimed without a run of the generator', () => expect(why(prove([generated]))).toMatch(/nobody ran the generator/))
  it('is proven when the generator writes the same', () => expect(prove([generated], { regenerated: new Set(['api/x.pb.go']) })).toMatchObject({ proven: true, kind: 'generated' }))
  it('needs the header too', () => expect(prove([goFile('var a = 1', 'var a = 2')], { regenerated: new Set(['services/returns/a.go']) }).proven).toBe(false))
})
