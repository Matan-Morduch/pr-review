import { execFileSync } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, expect, it, vi } from 'vitest'
import { sandboxEnv, sandboxFetch } from '../../server/sandbox/prepare.ts'

// The seeded sandbox with the real server: the PR page attaches a session through PUT /api/review, as the browser does.
const root = path.join(mkdtempSync(path.join(tmpdir(), 'pr-session-machine-')), 'box')
const file = (name: string) => path.join(root, 'data', name)
const REF = 'anchor-g/mono#77001'
let server: Server
let base = ''
let machines: typeof import('../../server/machines.ts')

const api = async (route: string, init?: RequestInit) => {
  const answer = await globalThis.fetch(`${base}${route}`, init)
  expect(answer.status).toBe(200)
  return answer.json() as Promise<Record<string, unknown>>
}
const listen = (on: Server) => new Promise<number>((resolve) => on.listen(0, '127.0.0.1', () => resolve((on.address() as { port: number }).port)))

beforeAll(async () => {
  execFileSync(process.execPath, ['sandbox/seed.mjs', root], { stdio: 'ignore' })
  vi.stubEnv('PR_REVIEW_DATA_DIR', path.join(root, 'data'))
  vi.stubEnv('PR_REVIEW_SANDBOX', root)
  for (const [name, value] of Object.entries(sandboxEnv({ LANG: 'C' }, root, path.resolve('sandbox/bin'), path.dirname(process.execPath)))) vi.stubEnv(name, value)
  const fake = sandboxFetch(root)
  const real = globalThis.fetch
  vi.stubGlobal('fetch', ((input, init) => (String(input).startsWith('http://127.0.0.1') ? real(input, init) : fake(input, init))) as typeof fetch)
  // As on the live #15405: the project's machine was saved for the PR before the app knew where its slice was built.
  writeFileSync(file('machines.json'), JSON.stringify({ machines: [{ id: 'anchor-mac', name: 'anchor-mac', host: 'anchor-mac' }, { id: 'homebox', name: 'homebox', host: 'homebox' }], projects: { 'ANCR-7700': 'homebox' }, prs: { [REF]: 'homebox' } }))
  writeFileSync(
    file('work/w-machine-guard.json'),
    JSON.stringify({ id: 'w-machine-guard', ticket: 'ANCR-7700', machine: 'homebox', sessions: [{ name: 'ancr-7700-s1', machine: 'anchor-mac', branch: 'ancr-7700-s1', at: '2026-12-17T11:57:10.890Z' }], buildMarks: { S1: { state: 'done', pr: 77001 } } }),
  )
  const { apiMiddleware } = await import('../../server/api.ts')
  machines = await import('../../server/machines.ts')
  server = createServer((req, res) => {
    req.url = (req.url ?? '/').replace(/^\/api/, '')
    apiMiddleware(req, res)
  })
  base = `http://127.0.0.1:${await listen(server)}/api`
}, 60_000)

afterAll(() => {
  server?.close()
})

it('a session the PR page attaches works on the machine its checkout was found on, so its runs go there too', async () => {
  const ref = encodeURIComponent(REF)
  expect((await api(`/machines?ref=${ref}`)).prMachine).toBe('anchor-mac')
  expect(machines.hostOfPr({ owner: 'anchor-g', repo: 'mono', number: 77001 })).toBe('anchor-mac')

  const tree = '/Users/someone/pr-review-worktrees/mono-77001'
  const target = { cwd: tree, worktree: tree, sessionId: '8ab9acc1-3758-4367-a99b-91f349c86174', started: false }
  await api(`/review?ref=${ref}&revision=0`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ target, cycles: [], chat: [], questions: [] }) })

  expect((await api(`/machines?ref=${ref}`)).prMachine).toBe('anchor-mac')
  expect(machines.hostOfPr({ owner: 'anchor-g', repo: 'mono', number: 77001 })).toBe('anchor-mac')

  // A new session id on the same checkout (Order again in a new session) keeps the machine.
  await api(`/review?ref=${ref}&revision=1`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ target: { ...target, sessionId: '8c369128-b969-448a-bc95-c20d67d27a63' }, cycles: [], chat: [], questions: [] }) })
  expect(machines.hostOfPr({ owner: 'anchor-g', repo: 'mono', number: 77001 })).toBe('anchor-mac')
}, 30_000)
