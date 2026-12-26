import { describe, expect, it } from 'vitest'
import { flagNamesIn, isFlagFile, registeredFlags, repairPrs } from './closing'

describe('flags and repairs named by the fix', () => {
  it('finds flag-like names in titles and summaries', () => {
    expect(flagNamesIn(['fix: [ANCR-8419] previews, behind TOTALS_PREVIEW_PRICES_PRICE_INCREASES', 'Behind TOTALS_PREVIEW_PRICES_PRICE_INCREASES (closed)', 'go/servers ANCR-8419 x'])).toEqual(['TOTALS_PREVIEW_PRICES_PRICE_INCREASES'])
  })

  it('counts a name as a flag only where the code registers feature flags', () => {
    expect(isFlagFile('go/servers/feature-flags/model/feature-flag-names.go')).toBe(true)
    expect(isFlagFile('packages/frontend/src/featureFlags.ts')).toBe(true)
    expect(isFlagFile('node-services/ts-infra/src/feature-flags/vendor-flags.ts')).toBe(true)
    expect(isFlagFile('go/go-infra/common/error-utils/app-error.go')).toBe(false)
    expect(isFlagFile('go/servers/feature-flags/model/feature-flag-names_test.go')).toBe(false)
    expect(isFlagFile('docs/plans/2026-02-04-feature-flags-v2-design.md')).toBe(false)
    // ANCR-8724: the flag was dropped in review, and the error code the fix stops answering is not a flag.
    const found = {
      REUSE_OLDEST_ADHOC_RELATIONSHIP: [],
      MULTIPLE_ADHOC_RELATIONSHIPS: ['go/go-infra/common/error-utils/app-error.go', 'go/servers/services/backoffice-api/docs/swagger.json'],
      DEVTEST_VENDOR_EMAIL: ['.github/workflows/devtest.yml'],
      ENFORCE_VENDOR_COLLECTION_LIMIT: ['go/servers/feature-flags/model/feature-flag-names.go', 'go/servers/billing/limit.go'],
    }
    expect(registeredFlags(found)).toEqual({ REUSE_OLDEST_ADHOC_RELATIONSHIP: false, MULTIPLE_ADHOC_RELATIONSHIPS: false, DEVTEST_VENDOR_EMAIL: false, ENFORCE_VENDOR_COLLECTION_LIMIT: true })
  })

  it('finds pull requests that repair data or run a migration', () => {
    expect(repairPrs([{ number: 14371, title: 'fix(migration-tool): [ANCR-9150] repair bill-in-stages stages', merged: true, open: false, devTested: false }, { number: 14381, title: 'fix(relationships): refuse', merged: true, open: false, devTested: true }]).map((pr) => pr.number)).toEqual([14371])
  })
})
