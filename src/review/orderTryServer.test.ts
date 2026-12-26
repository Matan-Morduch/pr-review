import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { beforeAll, describe, expect, it, vi } from 'vitest'

// Only the refusals: a try that starts is a real Claude run, checked in the sandbox instead.
const root = mkdtempSync(path.join(tmpdir(), 'order-try-'))
const dataDir = path.join(root, 'data')
mkdirSync(dataDir)
let server: typeof import('../../server/orderTry.ts')
const post = (body: Record<string, unknown>) => server.orderTryRoute('POST', async () => body)

beforeAll(async () => {
  vi.stubEnv('PR_REVIEW_DATA_DIR', dataDir)
  vi.stubEnv('PR_REVIEW_DEFAULT_REPO', 'anchor-g/mono')
  await import('../../server/foldAudit.ts')
  server = await import('../../server/orderTry.ts')
})

describe('starting a try of unsaved rules', () => {
  it('shows no try before the first one', async () => {
    expect(await server.orderTryRoute('GET', async () => ({}))).toEqual({ state: 'none' })
  })

  it('needs a pull request, a part and some text', async () => {
    await expect(post({ pr: 'nothing', part: 'rules', text: 'x' })).rejects.toThrow('Give the number of a pull request')
    await expect(post({ pr: '14738', part: 'other', text: 'x' })).rejects.toThrow('Say which rules')
    await expect(post({ pr: '14738', part: 'rules', text: ' ' })).rejects.toThrow('The rules cannot be empty')
  })

  it('needs the folder Claude reviews the pull request in', async () => {
    await expect(post({ pr: '14738', part: 'rules', text: '# Mine' })).rejects.toThrow('Claude has no folder for #14738 yet')
    writeFileSync(path.join(dataDir, 'anchor-g__mono__14738.review.json'), JSON.stringify({ cycles: [] }))
    await expect(post({ pr: '14738', part: 'rules', text: '# Mine' })).rejects.toThrow('Claude has no folder for #14738 yet')
  })
})
