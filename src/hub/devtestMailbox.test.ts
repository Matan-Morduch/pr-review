import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { beforeAll, describe, expect, it, vi } from 'vitest'

const dataDir = mkdtempSync(path.join(tmpdir(), 'mailbox-data-'))
let hub: typeof import('../../server/hub.ts')

beforeAll(async () => {
  vi.stubEnv('PR_REVIEW_DATA_DIR', dataDir)
  hub = await import('../../server/hub.ts')
})

describe('the dev test mailbox setting', () => {
  it('saves the mailbox, keeps the password when left empty and never returns it', async () => {
    expect(await hub.saveDevtestMailbox({ user: 'agent@example.com', appPassword: 'abcd efgh ijkl mnop' })).toEqual({ user: 'agent@example.com', saved: true })
    expect(await hub.saveDevtestMailbox({ user: 'agent2@example.com', appPassword: '' })).toEqual({ user: 'agent2@example.com', saved: true })
    expect(await hub.devtestMailbox()).toEqual({ user: 'agent2@example.com', appPassword: 'abcdefghijklmnop' })
    expect(JSON.stringify(await hub.devtestMailboxView())).not.toContain('abcd')
    expect((readFileSync(path.join(dataDir, 'config.json')).length)).toBeGreaterThan(0)
  })

  it('refuses a bad address and clears on request', async () => {
    await expect(hub.saveDevtestMailbox({ user: 'not-an-address', appPassword: 'x' })).rejects.toThrow('Enter the mailbox address')
    expect(await hub.saveDevtestMailbox({ clear: true })).toEqual({ user: '', saved: false })
  })
})
