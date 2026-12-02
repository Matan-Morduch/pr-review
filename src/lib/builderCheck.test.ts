import { describe, expect, it } from 'vitest'
import { builderFindings, isBuilderFile, isBuilderTestFile, isTestCode, mergeFindings, productionUsesOf } from './builderCheck'

const patch = (...added: string[]) => `@@ -0,0 +1,${added.length} @@\n${added.map((line) => `+${line}`).join('\n')}`

const rulesOf = (files: { path: string; patch: string }[]) => builderFindings(files).map((finding) => `${finding.rule} ${finding.path}${finding.line === null ? '' : `:${finding.line}`}`)

describe('builderFindings', () => {
  it('says nothing about a plain builder used from a test', () => {
    expect(
      rulesOf([
        { path: 'go/invoices/invoice-builder.go', patch: patch('type InvoiceBuilder struct{}', 'func NewInvoiceBuilder() *InvoiceBuilder {', '  return &InvoiceBuilder{}', '}') },
        { path: 'go/invoices/handler_test.go', patch: patch('invoice := NewInvoiceBuilder().Build()') },
      ]),
    ).toEqual([])
  })

  it('reports a condition or loop added to a builder file, once per file, at the first such line', () => {
    expect(rulesOf([{ path: 'go/invoices/invoice-builder.go', patch: patch('func (b *InvoiceBuilder) Build() Invoice {', '  if b.total == 0 {', '    for _, line := range b.lines {', '    }', '  }', '}') }])).toEqual([
      'logic go/invoices/invoice-builder.go:2',
    ])
  })

  it('reports a test file written for a builder', () => {
    expect(rulesOf([{ path: 'go/invoices/invoice-builder_test.go', patch: patch('func TestBuilder(t *testing.T) {}') }])).toEqual(['test-file go/invoices/invoice-builder_test.go'])
    expect(rulesOf([{ path: 'src/invoice.builder.test.ts', patch: patch("it('builds', () => {})") }])).toEqual(['test-file src/invoice.builder.test.ts'])
  })

  it('reports production code that uses a builder this PR declares', () => {
    expect(
      rulesOf([
        { path: 'go/invoices/invoice-builder.go', patch: patch('func NewInvoiceBuilder() *InvoiceBuilder {') },
        { path: 'go/invoices/handler.go', patch: patch('package invoices', 'var seed = NewInvoiceBuilder().Build()') },
      ]),
    ).toEqual(['production-use go/invoices/handler.go:2'])
  })

  it('does not take test support code for production code', () => {
    const builder = { path: 'go/invoices/invoice-builder.go', patch: patch('func NewInvoiceBuilder() *InvoiceBuilder {') }
    const use = patch('var seed = NewInvoiceBuilder().Build()')
    expect(rulesOf([builder, { path: 'go/invoices/drivers/invoice-driver.go', patch: use }])).toEqual([])
    expect(rulesOf([builder, { path: 'go/fake-billing/server.go', patch: use }])).toEqual([])
    expect(rulesOf([builder, { path: 'go/invoices/other-builder.go', patch: use }])).toEqual([])
  })

  it('does not match a builder name inside a longer name, or across languages', () => {
    expect(
      rulesOf([
        { path: 'go/invoices/invoice-builder.go', patch: patch('func NewInvoiceBuilder() *InvoiceBuilder {') },
        { path: 'go/invoices/handler.go', patch: patch('x := NewInvoiceBuilderFactory()') },
        { path: 'packages/app/handler.ts', patch: patch('const x = NewInvoiceBuilder()') },
      ]),
    ).toEqual([])
  })
})

describe('productionUsesOf', () => {
  const added = (path: string) => new Set(path === 'go/handler.go' ? [10] : [3])

  it('reports a use on an added production line of a name declared in a builder file', () => {
    expect(productionUsesOf([{ file: 'go/handler.go', line: 10, name: 'NewInvoiceBuilder', defFile: 'go/invoice-builder.go' }], added)).toEqual([
      { rule: 'production-use', path: 'go/handler.go', line: 10, detail: 'NewInvoiceBuilder from go/invoice-builder.go' },
    ])
  })

  it('ignores lines the PR does not add, test files, and names declared elsewhere', () => {
    expect(
      productionUsesOf(
        [
          { file: 'go/handler.go', line: 11, name: 'NewInvoiceBuilder', defFile: 'go/invoice-builder.go' },
          { file: 'go/handler_test.go', line: 3, name: 'NewInvoiceBuilder', defFile: 'go/invoice-builder.go' },
          { file: 'go/handler.go', line: 10, name: 'NewWriter', defFile: 'go/writer.go' },
          { file: 'go/handler.go', line: 10, name: 'Builder' },
        ],
        added,
      ),
    ).toEqual([])
  })
})

describe('file kinds', () => {
  it('knows builder files, their test files and test code', () => {
    expect(isBuilderFile('go/x/invoice-builder.go')).toBe(true)
    expect(isBuilderFile('go/x/app-payment-builders/payments-module.go')).toBe(false)
    expect(isBuilderFile('go/x/app-payment-builders/build-payout-handler.go')).toBe(false)
    expect(isBuilderFile('go/x/rebuilder.go')).toBe(false)
    expect(isBuilderTestFile('go/x/invoice-builder_test.go')).toBe(true)
    expect(isBuilderTestFile('go/x/invoice_test.go')).toBe(false)
    expect(isTestCode('go/x/invoice_test.go')).toBe(true)
    expect(isTestCode('go/x/invoice.go')).toBe(false)
  })
})

describe('mergeFindings', () => {
  it('keeps one finding per rule, file and line', () => {
    const finding = { rule: 'production-use' as const, path: 'a.go', line: 4, detail: 'first' }
    expect(mergeFindings([finding], [{ ...finding, detail: 'second' }, { ...finding, line: 5 }])).toHaveLength(2)
  })
})
