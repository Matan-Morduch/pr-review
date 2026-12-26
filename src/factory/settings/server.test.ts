import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { readStored } from './model'

const dataDir = mkdtempSync(path.join(tmpdir(), 'settings-data-'))
const file = path.join(dataDir, 'settings.json')
let server: typeof import('../../../server/settings.ts')

beforeAll(async () => {
  vi.stubEnv('PR_REVIEW_DATA_DIR', dataDir)
  server = await import('../../../server/settings.ts')
})
beforeEach(() => writeFileSync(file, '{}'))

describe('settings on the server', () => {
  it('starts with safe values and nothing imported', async () => {
    expect(await server.loadSettings()).toMatchObject({ version: 1, revision: 0, importedAt: null, values: { typesFirst: false, macNotifications: true, review: { foldProven: true } } })
  })
  it('keeps what an older tab does not send', async () => {
    await server.saveSettings({ revision: 0, values: { review: { foldProven: false, neverFold: [] } } })
    const saved = await server.saveSettings({ revision: 1, values: { typesFirst: true } })
    expect(saved).toMatchObject({ revision: 2, values: { typesFirst: true, review: { foldProven: false, neverFold: [] } } })
    expect(readStored(JSON.parse(readFileSync(file, 'utf8')))).toEqual(saved)
    expect(await server.reviewSettings()).toEqual({ foldProven: false, neverFold: [] })
  })
  it('refuses old revisions and broken values, and keeps the file', async () => {
    const both = await Promise.allSettled([server.saveSettings({ revision: 0, values: {} }), server.saveSettings({ revision: 0, values: {} })])
    expect(both.map((one) => one.status)).toEqual(['fulfilled', 'rejected'])
    await expect(server.saveSettings({ revision: 1, values: { drillKey: 'meta', usesKey: 'meta' } })).rejects.toThrow('clicks')
    await expect(server.saveSettings({ revision: 1, values: { review: { foldProven: true, neverFold: [{ name: 'x', paths: [] }] } } })).rejects.toThrow('always stays open')
    expect((await server.loadSettings()).revision).toBe(1)
  })
  it('ignores quiet hours, saved before they were removed or sent by an old tab', async () => {
    const quietHours = { on: true, from: '20:00', to: '08:00', zone: 'Asia/Jerusalem' }
    writeFileSync(file, JSON.stringify({ version: 1, revision: 4, importedAt: 'x', values: { typesFirst: true, macNotifications: false, quietHours } }))
    expect((await server.loadSettings()).values).toMatchObject({ typesFirst: true, macNotifications: false })
    const saved = await server.saveSettings({ revision: 4, values: { quietHours: { ...quietHours, from: '8pm' }, macNotifications: true } })
    expect(saved).toMatchObject({ revision: 5, values: { typesFirst: true, macNotifications: true } })
    expect(readFileSync(file, 'utf8')).not.toContain('quietHours')
  })
  it('drops shortcuts it does not know', async () => {
    const saved = await server.saveSettings({ revision: 0, values: { shortcuts: { nextStep: null, longGone: null } } })
    expect(saved.values.shortcuts).toEqual({ nextStep: null })
  })
})
