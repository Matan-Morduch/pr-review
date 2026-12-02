import { randomUUID } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { currentRun, type OnFinish, REMOTE_PATH, startRun, stopRun } from './claude.ts'
import { DATA_DIR, HttpError, readJson, writeJson } from './store.ts'
import { runRemoteNode } from './vm.ts'
import { hostOfPr } from './machines.ts'
import type { PrRef } from '../src/lib/prRef.ts'
import { explainPrompt } from '../src/review/explainPrompt.ts'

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
const pageFile = (ref: PrRef) => path.join(DATA_DIR, 'explain', `${stem(ref)}.html`)
const metaFile = (ref: PrRef) => path.join(DATA_DIR, 'explain', `${stem(ref)}.json`)
export const explainKey = (ref: PrRef) => `explain:${ref.owner}/${ref.repo}#${ref.number}`.toLowerCase()

const failures = new Map<string, string>()

export const loadExplain = async (ref: PrRef): Promise<ExplainView> => ({
  page: (await readJson(metaFile(ref))) as ExplainMeta | null,
  running: currentRun(explainKey(ref))?.status === 'running',
  failure: failures.get(explainKey(ref)) ?? null,
})

const KEY_FORWARDER = `<script>
addEventListener('keydown', (event) => {
  const typing = event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement
  if (typing && !event.metaKey && !event.ctrlKey && !event.altKey) return
  parent.postMessage({ prReviewKey: { code: event.code, metaKey: event.metaKey, ctrlKey: event.ctrlKey, altKey: event.altKey, shiftKey: event.shiftKey } }, '*')
})
</script>`

export const readExplainPage = (ref: PrRef) =>
  readFile(pageFile(ref), 'utf8')
    .then((html) => html + KEY_FORWARDER)
    .catch(() => null)

const PLACE_SCRIPT = String.raw`
const fs = require('fs'), path = require('path'), os = require('os')
const dir = path.join(os.homedir(), 'pr-review-explain')
fs.mkdirSync(dir, { recursive: true })
const file = path.join(dir, INPUT.name)
try { fs.unlinkSync(file) } catch {}
process.stdout.write('\n@@RESULT@@' + JSON.stringify({ file }))
`

const READ_SCRIPT = String.raw`
const fs = require('fs')
let result
try {
  const size = fs.statSync(INPUT.file).size
  result = size > INPUT.max ? { error: 'The page is larger than ' + Math.round(INPUT.max / 1048576) + ' MB.' } : { html: fs.readFileSync(INPUT.file, 'utf8') }
} catch {
  result = { error: 'Claude finished without writing the page.' }
}
process.stdout.write('\n@@RESULT@@' + JSON.stringify(result))
`

export const runExplain = async (ref: PrRef, body: Record<string, unknown>): Promise<ExplainView> => {
  const key = explainKey(ref)
  if (currentRun(key)?.status === 'running') throw new HttpError(409, 'An explanation is already being generated for this PR')
  const { worktree, headSha, baseRef, title } = body
  if (typeof worktree !== 'string' || !REMOTE_PATH.test(worktree) || worktree.includes('..')) throw new HttpError(400, 'Invalid worktree path')
  if (typeof headSha !== 'string' || !SHA.test(headSha)) throw new HttpError(400, 'Invalid head commit')
  if (typeof baseRef !== 'string' || !BRANCH.test(baseRef)) throw new HttpError(400, 'Invalid base branch')
  const { file } = await runRemoteNode<{ file: string }>(PLACE_SCRIPT, { name: `${stem(ref)}.html` }, hostOfPr(ref))
  failures.delete(key)
  const prompt = explainPrompt({
    repo: `${ref.owner}/${ref.repo}`,
    number: ref.number,
    title: typeof title === 'string' ? title.replace(/["`\n]/g, ' ').slice(0, 300) : '',
    baseRef,
    headSha,
    outputPath: file,
  })
  const after: ExplainFollowUp = { type: 'explain', ref, file, headSha }
  startRun(key, { kind: 'explain', prompt, path: worktree, sessionId: randomUUID(), resume: false, host: hostOfPr(ref) }, afterExplain(after), after)
  return loadExplain(ref)
}

interface ExplainFollowUp {
  type: 'explain'
  ref: PrRef
  file: string
  headSha: string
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
  ({ ref, file, headSha }: ExplainFollowUp): OnFinish =>
  (status, result) => {
    const key = explainKey(ref)
    void (async () => {
      if (status === 'error') throw new Error(result || 'Claude stopped before finishing.')
      const read = await runRemoteNode<{ html?: string; error?: string }>(READ_SCRIPT, { file, max: MAX_PAGE_BYTES }, hostOfPr(ref))
      if (read.html === undefined) throw new Error(read.error ?? 'Could not read the page.')
      await mkdir(path.dirname(pageFile(ref)), { recursive: true })
      await writeFile(pageFile(ref), read.html)
      await writeJson(metaFile(ref), { headSha, generatedAt: new Date().toISOString(), bytes: read.html.length } satisfies ExplainMeta)
    })().catch((failure: unknown) => failures.set(key, failure instanceof Error ? failure.message : String(failure)))
  }

export const stopExplain = async (ref: PrRef): Promise<ExplainView> => {
  stopRun(explainKey(ref))
  return loadExplain(ref)
}

export const EXPLAIN_PAGE_HEADERS = {
  'Content-Type': 'text/html; charset=utf-8',
  'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data:; font-src data:; sandbox allow-scripts",
  'X-Content-Type-Options': 'nosniff',
  'Cache-Control': 'no-store',
}
