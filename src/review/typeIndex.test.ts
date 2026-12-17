import { describe, expect, it } from 'vitest'
import type { TypeUse } from '../api'
import type { DrillTarget } from './sections'
import { coversFile, describeElsewhere, drillableNames, isTypeIndexedPath, implementationsOf, implementsNotes, interfacesOf, fieldNamesDeclaredIn, keepLinksOf, linkFieldAccess, namesDeclaredOutside, targetsOfUse, useAt, usesByLine, usesOfDeclaration } from './typeIndex'

const file = 'go/servers/bulk-relationship-drafts/pricing/template-fingerprint.go'
const use = (line: number, col: number, recv: string, defLine: number): TypeUse => ({ file, line, col, name: 'String', kind: 'method', recv, defFile: file, defLine })
const index = usesByLine([use(25, 18, 'serviceFingerprints', 60), use(63, 37, 'serviceFingerprint', 34), use(63, 80, 'serviceFingerprints', 60)])
const target = (line: number, sectionId: string): DrillTarget => ({ sectionId, label: `method on x · template-fingerprint.go:${line}`, isMethod: true, directory: 'pricing' })

describe('type index lookups', () => {
  it('finds the use under the click, by line and nearest column', () => {
    expect(useAt(index, file, 25, 'String', 18)?.defLine).toBe(60)
    expect(useAt(index, file, 25, 'String', null)?.defLine).toBe(60)
    expect(useAt(index, file, 63, 'String', 38)?.defLine).toBe(34)
    expect(useAt(index, file, 63, 'String', 79)?.defLine).toBe(60)
    expect(useAt(index, file, 63, 'String', null)).toBeNull()
    expect(useAt(index, file, 26, 'String', 18)).toBeNull()
    expect(useAt(index, file, null, 'String', 18)).toBeNull()
  })

  it('picks only the declaration the type checker named', () => {
    expect(targetsOfUse(use(25, 18, 'serviceFingerprints', 60), [target(34, 'a'), target(60, 'b')])).toEqual([target(60, 'b')])
    expect(targetsOfUse(use(25, 18, 'serviceFingerprints', 99), [target(34, 'a'), target(60, 'b')])).toEqual([])
  })

  it('says where a name lives when the PR does not change it', () => {
    expect(describeElsewhere(use(1, 1, 'T', 60))).toContain('template-fingerprint.go:60')
    expect(describeElsewhere({ file, line: 1, col: 1, name: 'Sprintf', kind: 'func' })).toBe('Sprintf is declared outside this repository')
  })

  it('lists only the uses of one declaration, not of every same-named method', () => {
    expect(usesOfDeclaration(index, file, 60, 'String').map((found) => [found.line, found.col])).toEqual([
      [25, 18],
      [63, 80],
    ])
    expect(usesOfDeclaration(index, file, 34, 'String').map((found) => found.line)).toEqual([63])
    expect(usesOfDeclaration(index, file, 61, 'String')).toEqual([])
  })
})

describe('struct fields declared in the PR', () => {
  const field = (name: string, defLine: number): TypeUse => ({ file, line: 21, col: 22, name, kind: 'field', defFile: 'model/inputs.go', defLine })
  const fields = usesByLine([field('PastAgreements', 12), field('Unchanged', 40), use(25, 18, 'serviceFingerprints', 60)])

  it('names the fields whose declaration line is shown, and nothing else', () => {
    expect(fieldNamesDeclaredIn(fields, (_file, line) => line === 12 || line === 60)).toEqual(['PastAgreements'])
  })

  it('links a field access the highlighter marked as a member name', () => {
    const html = 'x := *i.<span style="color:#6CB6FF" data-nolink>PastAgreements</span> + i.<span data-nolink>Other</span>'
    expect(linkFieldAccess(html, new Set(['PastAgreements']))).toBe(
      'x := *i.<span style="color:#6CB6FF" data-nolink><span class="drill" data-sym="PastAgreements" title="⌘-click to open its declaration">PastAgreements</span></span> + i.<span data-nolink>Other</span>',
    )
    expect(linkFieldAccess(html, new Set())).toBe(html)
  })
})

describe('links only where a click leads somewhere', () => {
  const outside: TypeUse = { file, line: 30, col: 5, name: 'Clone', kind: 'func' }
  const elsewhere: TypeUse = { file, line: 30, col: 20, name: 'values', kind: 'func', defFile: 'other/unchanged.go', defLine: 3 }
  const names = drillableNames(usesByLine([use(25, 18, 'serviceFingerprints', 60), outside, elsewhere]), (shownFile, line) => shownFile === file && line === 60)

  it('lists a name on the line that uses it and on the line that declares it', () => {
    expect([...(names.get(`${file}|25`) ?? [])]).toEqual(['String'])
    expect([...(names.get(`${file}|60`) ?? [])]).toEqual(['String'])
    expect(names.has(`${file}|30`)).toBe(false)
  })

  it('drops the links of names that are not listed', () => {
    const link = (name: string) => `<span class="drill" data-sym="${name}" data-q="maps" title="t">${name}</span>`
    const html = `x := maps.${link('Clone')}(${link('values')}) + ${link('String')}`
    expect(keepLinksOf(html, new Set(['String']))).toBe(`x := maps.Clone(values) + ${link('String')}`)
    expect(keepLinksOf(html, null)).toBe(html)
  })

  it('marks the links whose declaration is outside the current review', () => {
    const link = (name: string) => `<span class="drill" data-sym="${name}" title="t">${name}</span>`
    const marked = keepLinksOf(`${link('Clone')} ${link('String')}`, new Set(['Clone', 'String']), new Set(['Clone']))
    expect(marked).toBe(`<span class="drill drill-outside" data-sym="Clone" title="t">Clone</span> ${link('String')}`)
    const outside = namesDeclaredOutside(index, (_file, line) => line === 34)
    expect([...outside.keys()].sort()).toEqual([`${file}|25`, `${file}|60`, `${file}|63`])
    expect(namesDeclaredOutside(index, () => true).size).toBe(0)
  })
})

describe('methods called through an interface', () => {
  const impl = { file, line: 171, name: 'Range', recv: 'pastPriceValues', iface: 'PricingTypeVisitor', ifaceFile: 'cost/cost.go', ifaceLine: 746 }
  const call: TypeUse = { file: 'cost/cost.go', line: 729, col: 18, name: 'Range', kind: 'method', recv: 'PricingTypeVisitor', defFile: 'cost/cost.go', defLine: 746 }
  const viaInterface = usesByLine([call], [impl])

  it('leads from the method to the calls of the interface method it implements', () => {
    const [found] = interfacesOf(viaInterface, file, 171, 'Range')
    expect(usesOfDeclaration(viaInterface, found.ifaceFile, found.ifaceLine, 'Range').map((use) => use.line)).toEqual([729])
    expect(interfacesOf(viaInterface, file, 172, 'Range')).toEqual([])
  })

  it('leads from the interface method to its implementations, and notes the method line', () => {
    expect(implementationsOf(viaInterface, 'cost/cost.go', 746, 'Range').map((found) => found.recv)).toEqual(['pastPriceValues'])
    expect(implementsNotes(viaInterface).get(`${file}|171`)).toBe('implements PricingTypeVisitor.Range')
  })
})

describe('which files the type index covers', () => {
  it('asks the index for Go and TypeScript files, nothing else', () => {
    expect(['a.go', 'a.ts', 'A.tsx', 'a.mts', 'a.cts', 'a.js', 'a.md', 'a.gohtml'].filter(isTypeIndexedPath)).toEqual(['a.go', 'a.ts', 'A.tsx', 'a.mts', 'a.cts'])
  })

  it('covers the files the checkers indexed, so a TypeScript file whose checker failed keeps matching by name', () => {
    const both = usesByLine([], [], ['svc/a.go', 'web/a.tsx'])
    expect(coversFile(both, 'web/a.tsx')).toBe(true)
    expect(coversFile(both, 'svc/a.go')).toBe(true)
    const goOnly = usesByLine([], [], ['svc/a.go'])
    expect(coversFile(goOnly, 'web/a.tsx')).toBe(false)
  })

  it('reads an index cached before TypeScript as covering the Go files only', () => {
    const old = usesByLine([])
    expect(coversFile(old, 'svc/a.go')).toBe(true)
    expect(coversFile(old, 'web/a.ts')).toBe(false)
  })
})
