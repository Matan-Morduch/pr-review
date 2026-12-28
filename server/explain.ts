import { randomUUID } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { currentRun, type OnFinish, REMOTE_PATH, startRun, stopRun } from './claude.ts'
import { DATA_DIR, HttpError, readJson, writeJson } from './store.ts'
import { runRemoteNode } from './vm.ts'
import { hostOfPr } from './machines.ts'
import type { PrRef } from '../src/lib/prRef.ts'
import { explainPrompt } from '../src/review/explainPrompt.ts'
import { testEvidencePrompt } from '../src/review/testEvidencePrompt.ts'
import { type WalkthroughKind, walkthroughKind } from '../src/review/walkthroughKind.ts'
import { readyEvidenceSkill } from './testEvidence.ts'

const MAX_PAGE_BYTES = 8 * 1024 * 1024
const SHA = /^[0-9a-f]{7,64}$/
const BRANCH = /^[A-Za-z0-9._][A-Za-z0-9._/-]*$/

export interface ExplainMeta {
  headSha: string
  generatedAt: string
  bytes: number
}

export interface ExplainView {
  page: ExplainMeta | null
  running: boolean
  failure: string | null
}

const stem = (ref: PrRef) => `${ref.owner}__${ref.repo}__${ref.number}`
// Each kind keeps its own page. A page from before there were two kinds is in the folder of "code".
const FOLDER: Record<WalkthroughKind, string> = { code: 'explain', tests: 'evidence' }
const pageFile = (ref: PrRef, kind: WalkthroughKind) => path.join(DATA_DIR, FOLDER[kind], `${stem(ref)}.html`)
const metaFile = (ref: PrRef, kind: WalkthroughKind) => path.join(DATA_DIR, FOLDER[kind], `${stem(ref)}.json`)
export const explainKey = (ref: PrRef, kind: WalkthroughKind) => `${FOLDER[kind]}:${ref.owner}/${ref.repo}#${ref.number}`.toLowerCase()

const failures = new Map<string, string>()
// Runs that are on their way: an install can take a minute, and a second click must not start a second run.
const starting = new Set<string>()

export const loadExplain = async (ref: PrRef, kind: WalkthroughKind): Promise<ExplainView> => ({
  page: (await readJson(metaFile(ref, kind))) as ExplainMeta | null,
  running: currentRun(explainKey(ref, kind))?.status === 'running',
  failure: failures.get(explainKey(ref, kind)) ?? null,
})

const KEY_FORWARDER = `<script>
addEventListener('keydown', (event) => {
  const typing = event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement
  if (typing && !event.metaKey && !event.ctrlKey && !event.altKey) return
  parent.postMessage({ prReviewKey: { code: event.code, metaKey: event.metaKey, ctrlKey: event.ctrlKey, altKey: event.altKey, shiftKey: event.shiftKey } }, '*')
})
</script>`

// The frame may open nothing by itself, so a link asks the app, which opens only pages of the PR's own repository.
const LINK_FORWARDER = `<script>
addEventListener('click', (event) => {
  const link = event.target instanceof Element ? event.target.closest('a[href^="http"]') : null
  if (!link) return
  event.preventDefault()
  parent.postMessage({ prReviewLink: link.href }, '*')
})
</script>`

// The pages come with a column of 900px or so. In full screen the app says so, and the column fills the window; what was at the top stays there.
const FULL_WIDTH = `<style>
html[data-wide] body, html[data-wide] body > * { max-width: none !important; }
html[data-wide] svg { max-width: min(100%, 1100px); }
</style>
<script>
addEventListener('message', (event) => {
  const wide = event.source === parent ? event.data?.prReviewWide : undefined
  if (typeof wide !== 'boolean' || wide === document.documentElement.hasAttribute('data-wide')) return
  const top = scrollY > 0 ? [...document.body.querySelectorAll('h1, h2, h3, h4, p, li, tr, pre, summary')].find((part) => part.getBoundingClientRect().bottom > 0 && part.getClientRects().length > 0) : undefined
  const before = top?.getBoundingClientRect().top
  document.documentElement.toggleAttribute('data-wide', wide)
  if (top) scrollBy({ top: top.getBoundingClientRect().top - before, behavior: 'instant' })
})
</script>`

const shownPage = (html: string, kind: WalkthroughKind): string => (kind === 'tests' ? html.replace(/<html(?=[\s>])/i, '<html data-theme="dark"') + LINK_FORWARDER : html) + KEY_FORWARDER + FULL_WIDTH

export const readExplainPage = (ref: PrRef, kind: WalkthroughKind) =>
  readFile(pageFile(ref, kind), 'utf8')
    .then((html) => shownPage(html, kind))
    .catch(() => null)

const PLACE_SCRIPT = String.raw`
const fs = require('fs'), path = require('path'), os = require('os')
const dir = path.join(os.homedir(), 'pr-review-explain')
fs.mkdirSync(dir, { recursive: true })
const file = path.join(dir, INPUT.name)
try { fs.unlinkSync(file) } catch {}
process.stdout.write('\n@@RESULT@@' + JSON.stringify({ file }))
`

// The skill keeps its notes beside its page, so it gets a folder of its own, empty at every start.
const PLACE_FOLDER_SCRIPT = String.raw`
const fs = require('fs'), path = require('path'), os = require('os')
const folder = path.join(os.homedir(), 'pr-review-explain', INPUT.name)
fs.rmSync(folder, { recursive: true, force: true })
fs.mkdirSync(folder, { recursive: true })
process.stdout.write('\n@@RESULT@@' + JSON.stringify({ folder }))
`

const READ_SCRIPT = String.raw`
const fs = require('fs'), path = require('path')
let result
try {
  const size = fs.statSync(INPUT.file).size
  result = size > INPUT.max ? { error: 'The page is larger than ' + Math.round(INPUT.max / 1048576) + ' MB.' } : { html: fs.readFileSync(INPUT.file, 'utf8') }
} catch {
  result = { error: 'Claude finished without writing the page.' }
}
try { result.headSha = JSON.parse(fs.readFileSync(path.join(path.dirname(INPUT.file), 'pr.json'), 'utf8')).head_sha } catch {}
process.stdout.write('\n@@RESULT@@' + JSON.stringify(result))
`

const promptOf = async (ref: PrRef, kind: WalkthroughKind, given: { title: unknown; baseRef: string; headSha: string; install: boolean }): Promise<{ prompt: string; file: string }> => {
  const repo = `${ref.owner}/${ref.repo}`
  if (kind === 'tests') {
    const skill = await readyEvidenceSkill(ref, given.install)
    const { folder } = await runRemoteNode<{ folder: string }>(PLACE_FOLDER_SCRIPT, { name: `${stem(ref)}.tests` }, hostOfPr(ref))
    return { prompt: testEvidencePrompt({ repo, number: ref.number, skill, folder }), file: `${folder}/index.html` }
  }
  const { file } = await runRemoteNode<{ file: string }>(PLACE_SCRIPT, { name: `${stem(ref)}.html` }, hostOfPr(ref))
  const title = typeof given.title === 'string' ? given.title.replace(/["`\n]/g, ' ').slice(0, 300) : ''
  return { prompt: explainPrompt({ repo, number: ref.number, title, baseRef: given.baseRef, headSha: given.headSha, outputPath: file }), file }
}

export const runExplain = async (ref: PrRef, kind: WalkthroughKind, body: Record<string, unknown>): Promise<ExplainView> => {
  const key = explainKey(ref, kind)
  if (currentRun(key)?.status === 'running' || starting.has(key)) throw new HttpError(409, 'Claude is already making this page')
  const { worktree, headSha, baseRef, title } = body
  if (typeof worktree !== 'string' || !REMOTE_PATH.test(worktree) || worktree.includes('..')) throw new HttpError(400, 'The folder of this PR has a name the app cannot use')
  if (typeof headSha !== 'string' || !SHA.test(headSha)) throw new HttpError(400, 'Invalid head commit')
  if (typeof baseRef !== 'string' || !BRANCH.test(baseRef)) throw new HttpError(400, 'Invalid base branch')
  starting.add(key)
  try {
    const { prompt, file } = await promptOf(ref, kind, { title, baseRef, headSha, install: body.install === true })
    failures.delete(key)
    const after: ExplainFollowUp = { type: 'explain', ref, file, headSha, kind }
    const run = { prompt, path: worktree, sessionId: randomUUID(), resume: false, host: hostOfPr(ref) }
    startRun(key, kind === 'tests' ? { ...run, kind: 'evidence' } : { ...run, kind: 'explain' }, afterExplain(after), after)
  } finally {
    starting.delete(key)
  }
  return loadExplain(ref, kind)
}

interface ExplainFollowUp {
  type: 'explain'
  ref: PrRef
  file: string
  headSha: string
  // Runs started before there were two kinds have none.
  kind?: WalkthroughKind
}

export const isExplainFollowUp = (value: unknown): value is ExplainFollowUp => {
  const followUp = value as Partial<ExplainFollowUp> | null
  const ref = followUp?.ref
  return (
    typeof followUp === 'object' &&
    followUp !== null &&
    followUp.type === 'explain' &&
    typeof followUp.file === 'string' &&
    typeof followUp.headSha === 'string' &&
    typeof ref === 'object' &&
    ref !== null &&
    typeof ref.owner === 'string' &&
    typeof ref.repo === 'string' &&
    typeof ref.number === 'number'
  )
}

export const afterExplain =
  ({ ref, file, headSha, kind: asked }: ExplainFollowUp): OnFinish =>
  (status, result) => {
    const kind = walkthroughKind(asked)
    const key = explainKey(ref, kind)
    void (async () => {
      if (status === 'error') throw new Error(result || 'Claude stopped before finishing.')
      const read = await runRemoteNode<{ html?: string; error?: string; headSha?: unknown }>(READ_SCRIPT, { file, max: MAX_PAGE_BYTES }, hostOfPr(ref))
      if (read.html === undefined) throw new Error(`${read.error ?? 'Could not read the page.'}${kind === 'tests' && result ? ` It said: ${result.slice(0, 300)}` : ''}`)
      await mkdir(path.dirname(pageFile(ref, kind)), { recursive: true })
      await writeFile(pageFile(ref, kind), read.html)
      // The skill picks the head commit itself, so its page may be newer than what you had open.
      const madeAt = kind === 'tests' && typeof read.headSha === 'string' && SHA.test(read.headSha) ? read.headSha : headSha
      await writeJson(metaFile(ref, kind), { headSha: madeAt, generatedAt: new Date().toISOString(), bytes: read.html.length } satisfies ExplainMeta)
    })().catch((failure: unknown) => failures.set(key, failure instanceof Error ? failure.message : String(failure)))
  }

export const stopExplain = async (ref: PrRef, kind: WalkthroughKind): Promise<ExplainView> => {
  stopRun(explainKey(ref, kind))
  return loadExplain(ref, kind)
}

export const EXPLAIN_PAGE_HEADERS = {
  'Content-Type': 'text/html; charset=utf-8',
  'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data:; font-src data:; sandbox allow-scripts",
  'X-Content-Type-Options': 'nosniff',
  'Cache-Control': 'no-store',
}
