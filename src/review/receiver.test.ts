import { describe, expect, it } from 'vitest'
import { goReturnTypes, narrowByReceiver, receiverTypeOf, type TypeFacts } from './receiver'
import type { DrillTarget } from './sections'

const signatures: Record<string, string> = {
  serviceFingerprintsOf: 'func serviceFingerprintsOf(columns []ServiceColumn) (serviceFingerprints, error) {',
  ServiceColumnsOf: 'func ServiceColumnsOf(template model.ProposalTemplate) ([]ServiceColumn, error) {',
  newPrinter: 'func newPrinter() *printer {',
}
const facts: TypeFacts = {
  returnsOf: (name) => (name in signatures ? goReturnTypes(signatures[name]) : null),
  isType: (name) => ['serviceFingerprints', 'serviceFingerprint'].includes(name),
}
const target = (receiver: string, sectionId: string): DrillTarget => ({ sectionId, label: `method on ${receiver} · f.go:1`, isMethod: true, directory: 'pricing' })
const one = target('serviceFingerprint', 'a')
const many = target('serviceFingerprints', 'b')

describe('receiver type of a variable', () => {
  it('reads the return types of a Go function', () => {
    expect(goReturnTypes(signatures.serviceFingerprintsOf)).toEqual(['serviceFingerprints', 'error'])
    expect(goReturnTypes(signatures.ServiceColumnsOf)).toEqual(['ServiceColumn', 'error'])
    expect(goReturnTypes(signatures.newPrinter)).toEqual(['printer'])
    expect(goReturnTypes('func (s serviceFingerprints) String() string {')).toEqual(['string'])
    expect(goReturnTypes('func named(a int) (result *pkg.Thing, err error) {')).toEqual(['Thing', 'error'])
    expect(goReturnTypes('func nothing() {')).toEqual([])
  })

  it('follows an assignment from a function declared in the changes', () => {
    const above = [
      'func TemplateFingerprintOf(template model.ProposalTemplate) (string, error) {',
      '\tcolumns, err := ServiceColumnsOf(template)',
      '\tif err != nil {',
      '\t\treturn "", err',
      '\t}',
      '\tservices, err := serviceFingerprintsOf(columns)',
      '\tif err != nil {',
    ]
    expect(receiverTypeOf('services', above, facts)).toBe('serviceFingerprints')
    expect(receiverTypeOf('columns', above, facts)).toBe('ServiceColumn')
    expect(narrowByReceiver([one, many], receiverTypeOf('services', above, facts))).toEqual([many])
  })

  it('reads literals, conversions, var declarations, parameters and receivers', () => {
    expect(receiverTypeOf('a', ['a := serviceFingerprint{name: "x"}'], facts)).toBe('serviceFingerprint')
    expect(receiverTypeOf('a', ['a := &serviceFingerprint{}'], facts)).toBe('serviceFingerprint')
    expect(receiverTypeOf('a', ['a := make(serviceFingerprints, 0, 3)'], facts)).toBe('serviceFingerprints')
    expect(receiverTypeOf('a', ['a := serviceFingerprints(raw)'], facts)).toBe('serviceFingerprints')
    expect(receiverTypeOf('a', ['var a serviceFingerprints'], facts)).toBe('serviceFingerprints')
    expect(receiverTypeOf('a', ['a := newPrinter()'], facts)).toBe('printer')
    expect(receiverTypeOf('s', ['func (s serviceFingerprints) String() string {'], facts)).toBe('serviceFingerprints')
    expect(receiverTypeOf('b', ['func join(a, b *serviceFingerprint, sep string) string {'], facts)).toBe('serviceFingerprint')
    expect(receiverTypeOf('v', ['if v, ok := newPrinter(); ok {'], facts)).toBe('printer')
  })

  it('gives up instead of guessing, and then keeps every candidate', () => {
    expect(receiverTypeOf('a', ['a := unknownCall()'], facts)).toBeNull()
    expect(receiverTypeOf('a', ['func other() {', 'b := 1'], facts)).toBeNull()
    expect(receiverTypeOf('a', ['a := serviceFingerprint{}', 'func next() {'], facts)).toBeNull()
    expect(receiverTypeOf(undefined, [], facts)).toBeNull()
    expect(narrowByReceiver([one, many], null)).toEqual([one, many])
    expect(narrowByReceiver([one, many], 'printer')).toEqual([one, many])
  })
})
