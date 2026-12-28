// Must be the first import of vite.config.ts: other modules read the environment when they load.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { FLOWS } from '../../src/help/howToUse.ts'
import { githubAnswer, linearAnswer } from './answers.ts'
import { productionAnswer } from './production.ts'
import { fakedWrite, outwardOf, readTokens, realReads } from './realReads.ts'
import { worldStore } from './world.ts'

const SECRETS = /^(GH_|GITHUB_|ANTHROPIC_|CLAUDE|LINEAR_|SLACK_|SSH_|AWS_|GOOGLE_|GIT_)/

export const sandboxRoot = (env: Record<string, string | undefined>): string | null => {
  if (!env.PR_REVIEW_SANDBOX) return null
  const root = path.resolve(env.PR_REVIEW_SANDBOX)
  const data = env.PR_REVIEW_DATA_DIR ? path.resolve(env.PR_REVIEW_DATA_DIR) : ''
  if (!data.startsWith(root + path.sep)) throw new Error('A sandbox needs PR_REVIEW_DATA_DIR inside PR_REVIEW_SANDBOX, so it can never write real review data')
  return root
}

export const sandboxEnv = (env: Record<string, string | undefined>, root: string, bin: string, nodeDir: string): Record<string, string> => {
  const kept = Object.entries(env).filter((entry): entry is [string, string] => entry[1] !== undefined && !SECRETS.test(entry[0]))
  return { ...Object.fromEntries(kept), HOME: path.join(root, 'home', 'server'), PATH: [bin, nodeDir, '/usr/bin', '/bin'].join(':'), PR_REVIEW_SANDBOX_BIN: bin, PR_REVIEW_SANDBOX_NODE: nodeDir }
}

export const sandboxFetch = (root: string): typeof fetch => {
  const store = worldStore(root)
  return async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input))
    const method = (init?.method ?? 'GET').toUpperCase()
    const body = typeof init?.body === 'string' ? (JSON.parse(init.body) as Record<string, unknown>) : {}
    const json = (status: number, value: unknown) =>
      typeof value === 'string' ? new Response(value, { status }) : new Response(JSON.stringify(value), { status, headers: { 'Content-Type': 'application/json' } })
    if (url.hostname === 'boapi.app.sayanchor.com') {
      const answer = productionAnswer(root, method, url, new Headers(init?.headers).get('cookie'), body)
      store.log({ to: 'production', method, url: url.pathname, ...(method === 'POST' ? { body } : {}) })
      return json(answer.status, answer.body)
    }
    if (url.hostname === 'api.linear.app') return json(200, linearAnswer(store, body as { query: string }))
    // One small made-up video for every flow but Deploy, whose video is missing.
    const videos = 'https://api.github.com/repos/Matan-Morduch/pr-review/releases'
    if (url.href.startsWith(videos) && !store.read().githubDown) {
      const movie = readFileSync(path.resolve('sandbox/video.mp4'))
      if (url.href === `${videos}/assets/1`) return new Response(movie)
      return json(200, { assets: FLOWS.filter((flow) => flow.id !== 'deploy').map((flow) => ({ id: 1, name: `${flow.id}.mp4`, size: movie.length, url: `${videos}/assets/1` })) })
    }
    if (url.hostname === 'api.github.com') {
      const answer = githubAnswer(store, method, url, body)
      return json(answer.status, answer.body)
    }
    store.log({ to: url.hostname, action: 'blocked', url: String(url), method })
    throw new Error(`The sandbox does not let the app reach ${url.hostname}`)
  }
}

// The real GitHub and Linear for reads, nothing for writes. `network` is the only way out.
export const readOnlyFetch = (root: string, read: ReturnType<typeof realReads>): typeof fetch => {
  const store = worldStore(root)
  return async (input, init) => {
    const request = input instanceof Request ? input : null
    const url = new URL(request ? request.url : String(input))
    const method = (init?.method ?? request?.method ?? 'GET').toUpperCase()
    const given = init?.body ?? (request?.body ? await request.clone().text() : null)
    const body = given === null || given === undefined ? null : typeof given === 'string' ? given : '(not text)'
    const asked = { url, method, body }
    const outward = outwardOf(asked)
    if (outward.kind === 'read') return read(url, outward, new Headers(init?.headers ?? request?.headers).get('accept') ?? 'application/json')
    store.log({ to: url.hostname, action: 'faked write', method, url: url.href, body: body?.slice(0, 2000) })
    if (url.hostname !== 'api.github.com' && url.hostname !== 'api.linear.app') throw new Error(`The sandbox does not let the app reach ${url.hostname}`)
    return new Response(JSON.stringify(fakedWrite(asked)), { status: 200, headers: { 'Content-Type': 'application/json' } })
  }
}

// What the fakes (fetch, ssh, gh, claude, herdr) kept inside is also told in the server's own log.
const tellOutward = (root: string): void => {
  const file = path.join(root, 'outward.jsonl')
  const size = () => (existsSync(file) ? readFileSync(file).length : 0)
  let told = size()
  setInterval(() => {
    const length = size()
    if (length <= told) return
    const fresh = readFileSync(file).subarray(told, length).toString('utf8')
    told = length
    for (const line of fresh.split('\n').filter(Boolean)) {
      const { to, action, method, url, args } = JSON.parse(line) as Record<string, unknown>
      const what = [method, url, action === 'faked write' ? null : action, Array.isArray(args) ? args.join(' ').slice(0, 120) : null].filter(Boolean).join(' ')
      console.log(`[pr-review] faked write: ${String(to)} ${what}`)
    }
  }, 2000).unref()
}

const root = process.env.VITEST ? null : sandboxRoot(process.env)
if (root) {
  const tokens = process.env.PR_REVIEW_SANDBOX_REAL_READS === '1' ? readTokens(process.env) : null
  const network = globalThis.fetch
  const env = sandboxEnv(process.env, root, path.resolve(process.cwd(), 'sandbox', 'bin'), path.dirname(process.execPath))
  for (const name of Object.keys(process.env)) if (!(name in env)) delete process.env[name]
  Object.assign(process.env, env)
  mkdirSync(env.HOME, { recursive: true })
  // A login shell (bash -lc) resets PATH from /etc/profile; this puts the fakes first again.
  writeFileSync(path.join(env.HOME, '.profile'), `export PATH="${env.PATH}"\n`)
  const answers = tokens ? readOnlyFetch(root, realReads({ network, tokens, cacheDir: path.join(root, 'reads') })) : sandboxFetch(root)
  // The real GitHub and Linear need time; without it a page that waits for them looks fast here.
  const delayMs = Number(process.env.PR_REVIEW_SANDBOX_DELAY_MS ?? 0)
  globalThis.fetch = delayMs > 0 ? async (...asked) => (await new Promise((resolve) => setTimeout(resolve, delayMs)), answers(...asked)) : answers
  if (tokens) tellOutward(root)
  console.log(`[pr-review] sandbox ${root}: ${tokens ? 'GitHub and Linear are really read, every write is faked; ssh, gh, claude and herdr are fakes' : 'GitHub, Linear, ssh, gh, claude and herdr are fakes'}`)
}
