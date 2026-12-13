import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { alertToReuse } from './work'

const dataDir = mkdtempSync(path.join(tmpdir(), 'alert-reuse-'))
let server: typeof import('../../server/work.ts')
beforeAll(async () => {
  vi.stubEnv('PR_REVIEW_DATA_DIR', dataDir)
  server = await import('../../server/work.ts')
})

const ALERT = 'https://anchor.slack.com/archives/C1/p1700000000000100'

describe('an alert typed on the New page', () => {
  it('opens the investigation that is there already and adds what is new, instead of starting a second one', async () => {
    const first = await server.createWork({ kind: 'alert', links: [ALERT], notes: 'Seen by Dana' })
    const again = await server.createWork({ kind: 'alert', links: [ALERT, 'https://sentry.io/x/1'], notes: 'Two more vendors' })
    expect(again.id).toBe(first.id)
    expect(again.links.map((link) => link.url)).toEqual([ALERT, 'https://sentry.io/x/1'])
    expect(again.notes).toBe('Seen by Dana\n\nTwo more vendors')
    expect((await server.listWork(true)).items).toHaveLength(1)
    expect((await server.createWork({ kind: 'alert', links: [ALERT], notes: 'Two more vendors' })).notes).toBe('Seen by Dana\n\nTwo more vendors')
  })

  it('starts a new one for another alert, for notes only, and after the first one was closed', async () => {
    const other = await server.createWork({ kind: 'alert', links: ['https://anchor.slack.com/archives/C1/p1700000000000999'] })
    const notes = await server.createWork({ kind: 'alert', notes: 'A customer called' })
    expect(new Set([other.id, notes.id]).size).toBe(2)
    await server.updateWork(other.id, { archived: true })
    expect((await server.createWork({ kind: 'alert', links: ['https://anchor.slack.com/archives/C1/p1700000000000999'] })).id).not.toBe(other.id)
  })
})

describe('two Slack links', () => {
  const item = { kind: 'alert', archived: false, links: [{ url: ALERT }] }
  it('are the same alert when they point into the same thread', () => {
    expect(alertToReuse([item], `${ALERT}?thread_ts=1700000000.000100&cid=C1`)).toBe(item)
    expect(alertToReuse([item], 'https://anchor.slack.com/archives/C1/p1700000000000777?thread_ts=1700000000.000100&cid=C1')).toBe(item)
    expect(alertToReuse([item], 'https://anchor.slack.com/archives/C2/p1700000000000100')).toBeNull()
  })
})
