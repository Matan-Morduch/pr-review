import { mkdirSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { sandboxEnv, sandboxFetch } from '../../server/sandbox/prepare.ts'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { alertToReuse } from './work'

// The sandbox's fakes stand in for ssh and the network: creating an item checks its machine, and that must never reach a real one.
const root = mkdtempSync(path.join(tmpdir(), 'alert-reuse-'))
const dataDir = path.join(root, 'data')
mkdirSync(dataDir)
let server: typeof import('../../server/work.ts')
beforeAll(async () => {
  vi.stubEnv('PR_REVIEW_DATA_DIR', dataDir)
  vi.stubEnv('PR_REVIEW_SANDBOX', root)
  for (const [name, value] of Object.entries(sandboxEnv({ LANG: 'C' }, root, path.resolve('sandbox/bin'), path.dirname(process.execPath)))) vi.stubEnv(name, value)
  vi.stubGlobal('fetch', sandboxFetch(root))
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

const open = (id: string, extra: Record<string, unknown> = {}) => ({ id, kind: 'alert', archived: false, started: false, step: null, links: [{ url: 'https://slack.com/archives/C1/p1' }], ...extra })

describe('pressing Investigate again on the same alert', () => {
  it('reuses an open investigation of that alert instead of making a second one', () => {
    expect(alertToReuse([open('w-other', { links: [{ url: 'https://slack.com/archives/C1/p2' }] }), open('w-stranded')], 'https://slack.com/archives/C1/p1')?.id).toBe('w-stranded')
  })

  it('starts fresh when the only one is closed', () => {
    expect(alertToReuse([open('w-closed', { archived: true })], 'https://slack.com/archives/C1/p1')).toBeNull()
  })
})
