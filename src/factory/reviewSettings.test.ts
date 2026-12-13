import { describe, expect, it } from 'vitest'
import { neverFoldRule, readReviewSettings, START_REVIEW } from './reviewSettings'

const ruleOf = (path: string, paths?: string[]) => neverFoldRule(paths ? { neverFold: [{ name: 'mine', paths }] } : START_REVIEW, path)?.name ?? null

describe('paths that never fold', () => {
  it('covers money, data changes, sign-in and the outside API from the start', () => {
    expect(ruleOf('services/ledger/reverse.go')).toBe('ledger')
    expect(ruleOf('services/billing/return.go')).toBe('billing')
    expect(ruleOf('web/src/BillingPage.tsx')).toBe('billing')
    expect(ruleOf('db/migrations/0042_add_column.sql')).toBe('migrations')
    expect(ruleOf('pkg/authService.ts')).toBe('auth')
    expect(ruleOf('services/external-api/routes.go')).toBe('external API routes')
    expect(ruleOf('services/externalapi/routes.go')).toBe('external API routes')
  })
  it('matches whole words only', () => {
    expect(ruleOf('web/src/author.ts')).toBeNull()
    expect(ruleOf('services/returns/route.go')).toBeNull()
    expect(ruleOf('services/api/external.go')).toBeNull()
  })
  it('reads a pattern with a slash or a star as a path', () => {
    expect(ruleOf('services/pay/out/send.go', ['pay/out'])).toBe('mine')
    expect(ruleOf('services/prepay/out/send.go', ['pay/out'])).toBeNull()
    expect(ruleOf('a/b.sql', ['*.sql'])).toBe('mine')
    expect(ruleOf('a/b.sqlx', ['*.sql'])).toBeNull()
    expect(ruleOf('services/x/y/z.go', ['services/**/z.go'])).toBe('mine')
    expect(ruleOf('a+b/c(1).go', ['a+b/c(1).go'])).toBe('mine')
  })
})

describe('stored review settings', () => {
  it('starts with the safe list, keeps an empty one, and drops rules that match nothing', () => {
    expect(readReviewSettings(undefined)).toEqual(START_REVIEW)
    expect(readReviewSettings({ foldProven: false, neverFold: [] })).toEqual({ foldProven: false, neverFold: [] })
    expect(readReviewSettings({ neverFold: [{ name: ' pay ', paths: [' pay ', '', 4, 'pay'] }, { name: '', paths: ['x'] }, { name: 'x', paths: [] }, null] }).neverFold).toEqual([{ name: 'pay', paths: ['pay'] }])
  })
})
