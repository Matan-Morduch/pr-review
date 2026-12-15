import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { readBuildId } from '../../server/buildId.ts'
import { offersReload } from './newVersion.ts'

const base = { mine: 'b1', served: 'b1', dismissed: null, unknownAction: false }

describe('offersReload', () => {
  it('stays quiet while the page runs the build the server runs', () => {
    expect(offersReload(base)).toBe(false)
  })
  it('offers a reload once the server runs another build', () => {
    expect(offersReload({ ...base, served: 'b2' })).toBe(true)
  })
  it('stays quiet when the server did not answer', () => {
    expect(offersReload({ ...base, served: null })).toBe(false)
  })
  it('stays quiet when the page does not know its own build', () => {
    expect(offersReload({ ...base, mine: '', served: 'b2' })).toBe(false)
  })
  it('stays quiet for the build Matan dismissed, and asks again for a later one', () => {
    expect(offersReload({ ...base, served: 'b2', dismissed: 'b2' })).toBe(false)
    expect(offersReload({ ...base, served: 'b3', dismissed: 'b2' })).toBe(true)
  })
  it('offers a reload for a next action this page does not know, unless the server runs this very build', () => {
    expect(offersReload({ ...base, served: null, unknownAction: true })).toBe(true)
    expect(offersReload({ ...base, served: 'b2', dismissed: 'b2', unknownAction: true })).toBe(true)
    expect(offersReload({ ...base, unknownAction: true })).toBe(false)
  })
})

describe('readBuildId', () => {
  it('reads the id the build wrote', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'build-id-'))
    writeFileSync(path.join(dir, 'build-id.txt'), 'abc123\n')
    expect(readBuildId(dir)).toBe('abc123')
  })
  it('is null without a build', () => {
    expect(readBuildId(mkdtempSync(path.join(tmpdir(), 'build-id-')))).toBe(null)
  })
})
