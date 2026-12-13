import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { DATA_DIR, HttpError, readJson, writeJson } from './store.ts'
import { REMOTE_PATH } from './claude.ts'
import { runRemoteNode } from './vm.ts'

export interface TypeUse {
  file: string
  line: number
  col: number
  name: string
  kind: 'func' | 'method' | 'type' | 'field' | 'const'
  recv?: string
  defFile?: string
  defLine?: number
}

export interface TypeImpl {
  file: string
  line: number
  name: string
  recv: string
  iface: string
  ifaceFile: string
  ifaceLine: number
}

export interface TypeIndex {
  headSha: string
  uses: TypeUse[]
  impls: TypeImpl[]
  errors: string[]
  tookMs: number
}

const SHA = /^[0-9a-f]{40}$/
const GO_FILE = /^[\w.@+-]+(\/[\w.@+-]+)*\.go$/
const MAX_FILES = 400
const SOURCE_FILE = path.resolve(process.cwd(), 'tools', 'typeindex', 'main.go')

const INDEX_SCRIPT = String.raw`
const fs = require('fs'), path = require('path'), os = require('os')
const { execFileSync } = require('child_process')
const done = (value) => process.stdout.write('\n@@RESULT@@' + JSON.stringify(value))
const started = Date.now()
const git = (...args) => {
  try { return execFileSync('git', ['-C', INPUT.worktree, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 120000 }).trim() } catch { return null }
}
const catchUp = () => {
  const before = git('rev-parse', 'HEAD')
  if (!before || before === INPUT.headSha) return { head: before, why: null }
  const branch = git('symbolic-ref', '--quiet', '--short', 'HEAD')
  if (branch) git('fetch', '--quiet', 'origin', branch)
  if (git('cat-file', '-e', INPUT.headSha + '^{commit}') === null) git('fetch', '--quiet', 'origin', INPUT.headSha)
  if (git('cat-file', '-e', INPUT.headSha + '^{commit}') === null) return { head: before, why: 'the PR head is not on this machine and could not be fetched' }
  if ((git('status', '--porcelain', '--untracked-files=no') || '') !== '') return { head: before, why: 'it has uncommitted changes, so it was left alone' }
  if (git('merge-base', '--is-ancestor', before, INPUT.headSha) !== null) {
    if (git('merge', '--ff-only', '--quiet', INPUT.headSha) === null) return { head: before, why: 'moving it forward failed' }
    return { head: git('rev-parse', 'HEAD'), why: null }
  }
  const pushedTips = branch ? (git('reflog', '--format=%H', 'refs/remotes/origin/' + branch) || '').split('\n').filter(Boolean) : []
  const wasPushed = pushedTips.some((tip) => tip === before || git('merge-base', '--is-ancestor', before, tip) !== null)
  if (!wasPushed) return { head: before, why: 'it has commits that were never pushed, so it was left alone' }
  if (git('reset', '--keep', '--quiet', INPUT.headSha) === null) return { head: before, why: 'moving it to the rebased PR failed' }
  return { head: git('rev-parse', 'HEAD'), why: null }
}
const { head, why } = catchUp()
if (head !== INPUT.headSha) {
  done({ skipped: 'The checkout is at ' + (head ? head.slice(0, 7) : 'an unknown commit') + ', not at the PR head ' + INPUT.headSha.slice(0, 7) + (why ? ': ' + why : '') + '.' })
} else {
  const toolDir = path.join(os.homedir(), 'pr-review-tools', 'typeindex')
  const binaryFor = (root) => {
    const goVersion = execFileSync('go', ['env', 'GOVERSION'], { cwd: root, encoding: 'utf8' }).trim()
    if (!/^go[0-9][\w.]*$/.test(goVersion)) throw new Error('Unexpected Go version ' + goVersion.slice(0, 40))
    const binary = path.join(toolDir, 'typeindex-' + INPUT.sourceHash + '-' + goVersion)
    if (!fs.existsSync(binary)) {
      fs.mkdirSync(toolDir, { recursive: true })
      fs.writeFileSync(path.join(toolDir, 'main.go'), INPUT.source)
      if (!fs.existsSync(path.join(toolDir, 'go.mod'))) execFileSync('go', ['mod', 'init', 'typeindex'], { cwd: toolDir, stdio: 'ignore' })
      execFileSync('go', ['build', '-o', binary, '.'], { cwd: toolDir, stdio: ['ignore', 'ignore', 'pipe'], env: { ...process.env, GOTOOLCHAIN: goVersion } })
    }
    return binary
  }
  const reasonOf = (error) => {
    const stderr = String((error && error.stderr) || '')
    const line = stderr.split('\n').find((text) => /^(panic|fatal error|error)[: ]/i.test(text.trim())) || stderr.trim().split('\n').slice(-1)[0] || ''
    return (line.trim() || String(error && error.message ? error.message : error)).slice(0, 300)
  }
  const moduleOf = (file) => {
    let dir = path.dirname(path.join(INPUT.worktree, file))
    while (dir.startsWith(INPUT.worktree)) {
      if (fs.existsSync(path.join(dir, 'go.mod'))) return dir
      dir = path.dirname(dir)
    }
    return null
  }
  const byModule = new Map()
  for (const file of INPUT.files) {
    if (!fs.existsSync(path.join(INPUT.worktree, file))) continue
    const root = moduleOf(file)
    if (!root) continue
    const files = byModule.get(root) || []
    files.push(path.relative(root, path.join(INPUT.worktree, file)))
    byModule.set(root, files)
  }
  const uses = [], impls = [], errors = []
  for (const [root, files] of byModule) {
    const dirs = [...new Set(files.map((file) => path.dirname(file)))]
    const prefix = path.relative(INPUT.worktree, root)
    const inRepo = (file) => (file ? path.join(prefix, file) : undefined)
    try {
      const raw = execFileSync(binaryFor(root), [...dirs, '--', ...files], { cwd: root, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, timeout: 240000, stdio: ['ignore', 'pipe', 'pipe'] })
      const result = JSON.parse(raw)
      for (const use of result.uses) uses.push({ ...use, file: inRepo(use.file), defFile: inRepo(use.defFile) })
      for (const impl of result.impls || []) impls.push({ ...impl, file: inRepo(impl.file), ifaceFile: inRepo(impl.ifaceFile) })
      errors.push(...result.errors.slice(0, 10))
    } catch (error) {
      errors.push(error && error.code === 'ETIMEDOUT' ? 'The type checker took over 4 minutes on ' + prefix + '. The first run on a new checkout is slow; try again.' : reasonOf(error))
    }
  }
  done({ uses, impls, errors, tookMs: Date.now() - started })
}
`

const cacheFile = (worktree: string, headSha: string, files: string[], sourceHash: string) =>
  path.join(DATA_DIR, 'typeindex', `${createHash('sha256').update(JSON.stringify([worktree, headSha, files, sourceHash])).digest('hex').slice(0, 32)}.json`)

const running = new Map<string, Promise<TypeIndex>>()

export const loadTypeIndex = async (body: Record<string, unknown>, host?: string): Promise<TypeIndex> => {
  const worktree = String(body.worktree ?? '')
  const headSha = String(body.headSha ?? '')
  const asked = Array.isArray(body.files) ? body.files : []
  if (!REMOTE_PATH.test(worktree) || worktree.includes('..') || !SHA.test(headSha)) throw new HttpError(400, 'Invalid checkout or commit')
  const files = [...new Set(asked.filter((file): file is string => typeof file === 'string' && GO_FILE.test(file) && !file.includes('..')))].sort().slice(0, MAX_FILES)
  if (files.length === 0) return { headSha, uses: [], impls: [], errors: [], tookMs: 0 }
  const source = await readFile(SOURCE_FILE, 'utf8')
  const sourceHash = createHash('sha256').update(source).digest('hex').slice(0, 16)
  const file = cacheFile(host ? `${host}:${worktree}` : worktree, headSha, files, sourceHash)
  const cached = (await readJson(file)) as TypeIndex | null
  if (cached?.headSha === headSha && Array.isArray(cached.uses)) return { ...cached, impls: cached.impls ?? [] }
  const pending =
    running.get(file) ??
    (async () => {
      const result = await runRemoteNode<{ skipped?: string; uses?: TypeUse[]; impls?: TypeImpl[]; errors?: string[]; tookMs?: number }>(INDEX_SCRIPT, { worktree, headSha, files, source, sourceHash }, host, 300_000)
      if (result.skipped) throw new HttpError(409, result.skipped)
      const index: TypeIndex = { headSha, uses: result.uses ?? [], impls: result.impls ?? [], errors: result.errors ?? [], tookMs: result.tookMs ?? 0 }
      if (index.uses.length > 0) await writeJson(file, index)
      return index
    })().finally(() => running.delete(file))
  running.set(file, pending)
  return pending
}
