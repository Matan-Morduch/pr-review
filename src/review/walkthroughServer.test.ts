import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { sandboxEnv, sandboxFetch } from '../../server/sandbox/prepare.ts'

// The seeded sandbox with the real server modules: ssh and Claude are fakes, the files of the made-up machine are real.
const root = path.join(mkdtempSync(path.join(tmpdir(), 'walkthrough-')), 'box')
const ref = { owner: 'anchor-g', repo: 'mono', number: 14737 }
const home = path.join(root, 'home', 'dev-vm')
const folder = path.join(home, 'pr-review-explain', 'anchor-g__mono__14737.tests')
const outward = () => (existsSync(path.join(root, 'outward.jsonl')) ? readFileSync(path.join(root, 'outward.jsonl'), 'utf8') : '').trim().split('\n').filter(Boolean).map((line) => JSON.parse(line) as { to: string; args?: string[]; prompt?: string })
const evidenceRuns = () => outward().filter((entry) => entry.to === 'claude' && entry.prompt?.includes('pr-test-evidence'))
const body = { worktree: path.join(home, 'wt', '14737'), headSha: 'a'.repeat(40), baseRef: 'ret-s2', title: 'T' }
let explain: typeof import('../../server/explain.ts')
let evidence: typeof import('../../server/testEvidence.ts')

beforeAll(async () => {
  execFileSync(process.execPath, ['sandbox/seed.mjs', root], { stdio: 'ignore' })
  vi.stubEnv('PR_REVIEW_DATA_DIR', path.join(root, 'data'))
  vi.stubEnv('PR_REVIEW_SANDBOX', root)
  for (const [name, value] of Object.entries(sandboxEnv({ LANG: 'C' }, root, path.resolve('sandbox/bin'), path.dirname(process.execPath)))) vi.stubEnv(name, value)
  vi.stubGlobal('fetch', sandboxFetch(root))
  writeFileSync(path.join(root, 'answers.json'), JSON.stringify([{ match: 'pr-test-evidence.*Output folder: `([^`]+)`', writes: { path: '$1/index.html', text: '<!DOCTYPE html><html lang="en"><body><a href="https://github.com/anchor-g/mono/pull/14737">PR</a></body></html>' }, text: 'Refunds are refused.', delayMs: 50 }]))
  // The page of today's app, from before there were two kinds.
  mkdirSync(path.join(root, 'data', 'explain'), { recursive: true })
  writeFileSync(path.join(root, 'data', 'explain', 'anchor-g__mono__14737.html'), '<!doctype html><html><body>Old page</body></html>')
  writeFileSync(path.join(root, 'data', 'explain', 'anchor-g__mono__14737.json'), JSON.stringify({ headSha: 'b'.repeat(40), generatedAt: '2026-12-01T10:00:00Z', bytes: 47 }))
  explain = await import('../../server/explain.ts')
  evidence = await import('../../server/testEvidence.ts')
}, 60_000)

describe('the walkthrough from the tests, on the server', { timeout: 30_000 }, () => {
  it('says that the plugin is missing, and starts and installs nothing without your click', async () => {
    expect(await evidence.loadEvidencePlugin(ref)).toEqual({ machine: 'dev-vm', state: 'missing' })
    await expect(explain.runExplain(ref, 'tests', body)).rejects.toThrow('From the tests is not installed on dev-vm')
    expect(outward().filter((entry) => entry.to === 'claude-plugin')).toEqual([])
    expect(evidenceRuns()).toEqual([])
  })

  it('installs it on your click, adds the list it comes from, and makes the page once', async () => {
    const [first, second] = await Promise.allSettled([explain.runExplain(ref, 'tests', { ...body, install: true }), explain.runExplain(ref, 'tests', { ...body, install: true })])
    expect(first.status).toBe('fulfilled')
    expect(second).toMatchObject({ status: 'rejected', reason: { message: 'Claude is already making this page' } })
    expect(outward().filter((entry) => entry.to === 'claude-plugin').map((entry) => entry.args?.join(' '))).toEqual([
      'install leeor-pr-test-evidence@dev-claude-plugins --scope user',
      'marketplace add anchor-g/dev-claude-plugins',
      'install leeor-pr-test-evidence@dev-claude-plugins --scope user',
    ])
    expect((await evidence.loadEvidencePlugin(ref)).state).toBe('ready')
    await vi.waitFor(async () => expect((await explain.loadExplain(ref, 'tests')).page).not.toBeNull(), { timeout: 15_000, interval: 50 })
    expect(evidenceRuns()).toHaveLength(1)
    expect(evidenceRuns()[0].prompt).toContain(folder)
    expect(evidenceRuns()[0].args).toContain('--disallowedTools')
  })

  it('keeps one page per kind, the old one included', async () => {
    expect(await explain.readExplainPage(ref, 'code')).toContain('Old page')
    expect((await explain.loadExplain(ref, 'code')).page?.headSha).toBe('b'.repeat(40))
    const page = await explain.readExplainPage(ref, 'tests')
    expect(page).toContain('<html data-theme="dark" lang="en">')
    expect(page).toContain('prReviewLink')
    expect(await explain.readExplainPage(ref, 'code')).not.toContain('prReviewLink')
  })

  it('gives each page, also an old one, what it needs to fill the window in full screen', async () => {
    for (const kind of ['code', 'tests'] as const) {
      const page = await explain.readExplainPage(ref, kind)
      expect(page).toContain('prReviewWide')
      expect(page).toContain('html[data-wide] body > *')
    }
  })

  it('empties its folder before the next run, and says what Claude said when no page came', async () => {
    writeFileSync(path.join(folder, 'evidence.json'), '{}')
    writeFileSync(path.join(root, 'answers.json'), JSON.stringify([{ match: 'pr-test-evidence', text: 'The checkout is not a clone of the repository.', delayMs: 50 }]))
    await explain.runExplain(ref, 'tests', body)
    expect(existsSync(path.join(folder, 'evidence.json'))).toBe(false)
    await vi.waitFor(async () => expect((await explain.loadExplain(ref, 'tests')).failure).toBe('Claude finished without writing the page. It said: The checkout is not a clone of the repository.'), { timeout: 15_000, interval: 50 })
    expect(await explain.readExplainPage(ref, 'tests')).toContain('/pull/14737')
  })

  it('a plugin that is turned off is said so', async () => {
    writeFileSync(path.join(home, '.claude', 'settings.json'), JSON.stringify({ enabledPlugins: { [evidence.EVIDENCE_PLUGIN]: false } }))
    expect((await evidence.loadEvidencePlugin(ref)).state).toBe('off')
    await expect(explain.runExplain(ref, 'tests', body)).rejects.toThrow('turned off on dev-vm')
  })
})
