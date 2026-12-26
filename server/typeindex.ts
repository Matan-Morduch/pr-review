import { createHash } from 'node:crypto'
import { readdir, readFile } from 'node:fs/promises'
import path from 'node:path'
import { gzipSync } from 'node:zlib'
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
  kind?: 'type' | 'method'
  methods?: number
}

export interface TypeIndex {
  headSha: string
  uses: TypeUse[]
  impls: TypeImpl[]
  errors: string[]
  tookMs: number
  indexed?: string[]
}

const SHA = /^[0-9a-f]{40}$/
const INDEXED_FILE = /^[\w.@+-]+(\/[\w.@+-]+)*\.(go|ts|tsx|mts|cts)$/
const MAX_FILES = 400
const SOURCE_FILE = path.resolve(process.cwd(), 'tools', 'typeindex', 'main.go')
const TS_SOURCE_FILE = path.resolve(process.cwd(), 'tools', 'typeindex', 'ts.cjs')
const TS_API_DIR = path.resolve(process.cwd(), 'node_modules', 'typescript-api')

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
const { execFile } = require('child_process')
const run = (file, args, options, stdin) => new Promise((resolve, reject) => {
  const child = execFile(file, args, { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, timeout: 240000, ...options }, (error, stdout, stderr) => (error ? reject(Object.assign(error, { stderr })) : resolve(stdout)))
  child.stdin.end(stdin || '')
})
const toolDir = path.join(os.homedir(), 'pr-review-tools', 'typeindex')
const goFiles = INPUT.files.filter((file) => file.endsWith('.go'))
const fallbackDir = path.join(toolDir, 'typescript-' + INPUT.tsVersion)
const fallback = path.join(fallbackDir, 'lib', 'typescript.js')
const hasOwnTypescript = (dir) => {
  try { return Number(require(require.resolve('typescript/package.json', { paths: [dir] })).version.split('.')[0]) < 7 } catch { return false }
}
const needsFallback = () => tsFiles.some((file) => !hasOwnTypescript(path.dirname(path.join(INPUT.worktree, file)))) && !fs.existsSync(fallback)
const installFallback = () => {
  const files = JSON.parse(require('zlib').gunzipSync(Buffer.from(INPUT.typescript, 'base64')).toString('utf8'))
  const temp = fallbackDir + '.' + process.pid
  for (const [name, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(temp, name)), { recursive: true })
    fs.writeFileSync(path.join(temp, name), text)
  }
  try { fs.renameSync(temp, fallbackDir) } catch { fs.rmSync(temp, { recursive: true, force: true }) }
}
const { head, why } = catchUp()
const tsFiles = INPUT.files.filter((file) => /\.(ts|tsx|mts|cts)$/.test(file) && fs.existsSync(path.join(INPUT.worktree, file)))
if (head !== INPUT.headSha) {
  done({ skipped: 'The checkout is at ' + (head ? head.slice(0, 7) : 'an unknown commit') + ', not at the PR head ' + INPUT.headSha.slice(0, 7) + (why ? ': ' + why : '') + '.' })
} else if (needsFallback() && !INPUT.typescript) {
  done({ needTypescript: true })
} else {
  if (INPUT.typescript && !fs.existsSync(fallback)) installFallback()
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
  const timedOut = (error) => error && (error.code === 'ETIMEDOUT' || error.killed)
  const moduleOf = (file) => {
    let dir = path.dirname(path.join(INPUT.worktree, file))
    while (dir.startsWith(INPUT.worktree)) {
      if (fs.existsSync(path.join(dir, 'go.mod'))) return dir
      dir = path.dirname(dir)
    }
    return null
  }
  const byModule = new Map()
  for (const file of goFiles) {
    if (!fs.existsSync(path.join(INPUT.worktree, file))) continue
    const root = moduleOf(file)
    if (!root) continue
    const files = byModule.get(root) || []
    files.push(path.relative(root, path.join(INPUT.worktree, file)))
    byModule.set(root, files)
  }
  const uses = [], impls = [], errors = [], indexed = []
  let incomplete = false
  const indexGo = async () => {
    for (const [root, files] of byModule) {
      const dirs = [...new Set(files.map((file) => path.dirname(file)))]
      const prefix = path.relative(INPUT.worktree, root)
      const inRepo = (file) => (file ? path.join(prefix, file) : undefined)
      try {
        const raw = await run(binaryFor(root), [...dirs, '--', ...files], { cwd: root })
        const result = JSON.parse(raw)
        for (const use of result.uses) uses.push({ ...use, file: inRepo(use.file), defFile: inRepo(use.defFile) })
        for (const impl of result.impls || []) impls.push({ ...impl, file: inRepo(impl.file), ifaceFile: inRepo(impl.ifaceFile) })
        errors.push(...result.errors.slice(0, 10))
        indexed.push(...files.map(inRepo))
      } catch (error) {
        if (timedOut(error)) incomplete = true
        errors.push(timedOut(error) ? 'The type checker took over 4 minutes on ' + prefix + '. The first run on a new checkout is slow; try again.' : reasonOf(error))
      }
    }
  }
  const indexTs = async () => {
    if (tsFiles.length === 0) return
    const script = path.join(toolDir, 'ts-' + INPUT.tsHash + '.cjs')
    if (!fs.existsSync(script)) {
      fs.mkdirSync(toolDir, { recursive: true })
      fs.writeFileSync(script + '.' + process.pid, INPUT.tsSource)
      fs.renameSync(script + '.' + process.pid, script)
    }
    try {
      const input = { root: INPUT.worktree, files: tsFiles, fallback: fs.existsSync(fallback) ? fallback : null, budgetMs: 200000 }
      const result = JSON.parse(await run(process.execPath, ['--max-old-space-size=6144', script], { cwd: INPUT.worktree }, JSON.stringify(input)))
      uses.push(...result.uses)
      impls.push(...result.impls)
      errors.push(...result.errors.slice(0, 10))
      const failed = new Set(result.failed || [])
      indexed.push(...tsFiles.filter((file) => !failed.has(file)))
    } catch (error) {
      if (timedOut(error)) incomplete = true
      errors.push(timedOut(error) ? 'The TypeScript checker took over 4 minutes. The first run on a new checkout is slow; try again.' : 'TypeScript: ' + reasonOf(error))
    }
  }
  Promise.all([indexGo(), indexTs()]).then(() => done({ uses, impls, errors, indexed, incomplete, tookMs: Date.now() - started }))
}
`

const cacheFile = (worktree: string, headSha: string, files: string[], sourceHash: string) =>
  path.join(DATA_DIR, 'typeindex', `${createHash('sha256').update(JSON.stringify([worktree, headSha, files, sourceHash])).digest('hex').slice(0, 32)}.json`)

const languagesOf = (files: string[]) => [...new Set(files.map((file) => (file.endsWith('.go') ? 'go' : 'ts')))].sort()

const hashOf = (text: string) => createHash('sha256').update(text).digest('hex').slice(0, 16)

let typescriptBundle: Promise<{ version: string; bundle: string }> | null = null
const typescriptApi = () =>
  (typescriptBundle ??= (async () => {
    const pkg = await readFile(path.join(TS_API_DIR, 'package.json'), 'utf8')
    const files: Record<string, string> = { 'package.json': pkg }
    for (const name of await readdir(path.join(TS_API_DIR, 'lib'))) {
      if (name === 'typescript.js' || /^lib\..*\.d\.ts$/.test(name)) files[`lib/${name}`] = await readFile(path.join(TS_API_DIR, 'lib', name), 'utf8')
    }
    return { version: String((JSON.parse(pkg) as { version: string }).version), bundle: gzipSync(JSON.stringify(files)).toString('base64') }
  })().catch((error: unknown) => {
    typescriptBundle = null
    throw error
  }))

const running = new Map<string, Promise<TypeIndex>>()

type Answer = { skipped?: string; needTypescript?: boolean; uses?: TypeUse[]; impls?: TypeImpl[]; errors?: string[]; indexed?: string[]; incomplete?: boolean; tookMs?: number }

export const loadTypeIndex = async (body: Record<string, unknown>, host?: string): Promise<TypeIndex> => {
  const worktree = String(body.worktree ?? '')
  const headSha = String(body.headSha ?? '')
  const asked = Array.isArray(body.files) ? body.files : []
  if (!REMOTE_PATH.test(worktree) || worktree.includes('..') || !SHA.test(headSha)) throw new HttpError(400, 'The folder or the commit of this PR has a name the app cannot use')
  const files = [...new Set(asked.filter((file): file is string => typeof file === 'string' && INDEXED_FILE.test(file) && !file.includes('..')))].sort().slice(0, MAX_FILES)
  if (files.length === 0) return { headSha, uses: [], impls: [], errors: [], tookMs: 0 }
  const [source, tsSource] = await Promise.all([readFile(SOURCE_FILE, 'utf8'), readFile(TS_SOURCE_FILE, 'utf8')])
  const languages = languagesOf(files)
  const { version: tsVersion } = languages.includes('ts') ? await typescriptApi() : { version: '' }
  const sourceHash = hashOf(source)
  const tsHash = hashOf(`${tsSource}\n${tsVersion}`)
  const file = cacheFile(host ? `${host}:${worktree}` : worktree, headSha, files, `${sourceHash}:${tsHash}:${languages.join(',')}`)
  const cached = (await readJson(file)) as TypeIndex | null
  if (cached?.headSha === headSha && Array.isArray(cached.uses)) return { ...cached, impls: cached.impls ?? [] }
  const pending =
    running.get(file) ??
    (async () => {
      const input = { worktree, headSha, files, source, sourceHash, tsSource, tsHash, tsVersion }
      let result = await runRemoteNode<Answer>(INDEX_SCRIPT, input, host, 300_000)
      if (result.needTypescript) result = await runRemoteNode<Answer>(INDEX_SCRIPT, { ...input, typescript: (await typescriptApi()).bundle }, host, 300_000)
      if (result.skipped) throw new HttpError(409, result.skipped)
      const index: TypeIndex = { headSha, uses: result.uses ?? [], impls: result.impls ?? [], errors: result.errors ?? [], tookMs: result.tookMs ?? 0, indexed: result.indexed ?? [] }
      if (index.uses.length > 0 && !result.incomplete) await writeJson(file, index)
      return index
    })().finally(() => running.delete(file))
  running.set(file, pending)
  return pending
}
