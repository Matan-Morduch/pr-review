// Must be the first import of vite.config.ts: other modules read the environment when they load.
import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { githubAnswer, linearAnswer } from './answers.ts'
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
    if (url.hostname === 'api.linear.app') return json(200, linearAnswer(store, body as { query: string }))
    if (url.hostname === 'api.github.com') {
      const answer = githubAnswer(store, method, url, body)
      return json(answer.status, answer.body)
    }
    store.log({ to: url.hostname, action: 'blocked', url: String(url), method })
    throw new Error(`The sandbox does not let the app reach ${url.hostname}`)
  }
}

const root = process.env.VITEST ? null : sandboxRoot(process.env)
if (root) {
  const env = sandboxEnv(process.env, root, path.resolve(process.cwd(), 'sandbox', 'bin'), path.dirname(process.execPath))
  for (const name of Object.keys(process.env)) if (!(name in env)) delete process.env[name]
  Object.assign(process.env, env)
  mkdirSync(env.HOME, { recursive: true })
  // A login shell (bash -lc) resets PATH from /etc/profile; this puts the fakes first again.
  writeFileSync(path.join(env.HOME, '.profile'), `export PATH="${env.PATH}"\n`)
  globalThis.fetch = sandboxFetch(root)
  console.log(`[pr-review] sandbox ${root}: GitHub, Linear, ssh, gh, claude and herdr are fakes`)
}
