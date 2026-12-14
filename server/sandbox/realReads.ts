// The `copy` preview asks the real GitHub and Linear, but only to read. Whatever is not surely a read is a faked write and never leaves this machine.
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import path from 'node:path'

const GRAPHQL = new Set(['https://api.github.com/graphql', 'https://api.linear.app/graphql'])
const READ_HOSTS = new Set(['api.github.com', 'uploads.linear.app'])

export interface Asked {
  url: URL
  method: string
  body: string | null
}

export type Outward = { kind: 'read'; method: 'GET' | 'POST'; body: string | null } | { kind: 'write' }

// Deliberately blunt: the word "mutation" anywhere, even inside a text, makes it a write.
const readsOnly = (query: unknown): query is string => typeof query === 'string' && /^\s*(query\b|\{)/.test(query) && !/mutation|subscription/i.test(query)

export const outwardOf = ({ url, method, body }: Asked): Outward => {
  if (url.protocol !== 'https:' || url.port !== '' || url.username !== '') return { kind: 'write' }
  if (method === 'GET' && body === null && READ_HOSTS.has(url.hostname)) return { kind: 'read', method: 'GET', body: null }
  if (method !== 'POST' || !GRAPHQL.has(url.href) || body === null) return { kind: 'write' }
  try {
    const { query, variables } = JSON.parse(body) as { query?: unknown; variables?: unknown }
    // Built again from its two parts, so nothing else in the request can come along.
    return readsOnly(query) ? { kind: 'read', method: 'POST', body: JSON.stringify({ query, variables: variables ?? {} }) } : { kind: 'write' }
  } catch {
    return { kind: 'write' }
  }
}

const fakedGraphql = (body: string | null): unknown => {
  const text = body ?? ''
  if (text.includes('commentCreate')) return { data: { commentCreate: { success: true, comment: { url: 'https://linear.app/faked-write' } } } }
  if (text.includes('issueUpdate')) return { data: { issueUpdate: { success: true } } }
  if (text.includes('markPullRequestReadyForReview')) return { data: { markPullRequestReadyForReview: { pullRequest: { isDraft: false } } } }
  return { data: {} }
}

export const fakedWrite = ({ url, method, body }: Asked): unknown => {
  if (url.pathname === '/graphql') return fakedGraphql(body)
  if (method === 'PUT' && url.pathname.endsWith('/merge')) return { merged: true, sha: 'f'.repeat(40), message: 'faked write' }
  return {}
}

export interface Tokens {
  github: string
  linear: string
}

export interface RealReads {
  network: typeof fetch
  tokens: Tokens
  // Answers are kept here, so the preview does not use up the hourly limit the live app shares.
  cacheDir: string
  now?: () => number
}

const FRESH_MS = 10 * 60_000
const AT_A_COMMIT = /\/contents\/.+[?&]ref=[0-9a-f]{40}$|\/compare\/[0-9a-f]{40}\.\.\.[0-9a-f]{40}/

interface Kept {
  at: number
  type: string
  text: string
}

export const realReads = ({ network, tokens, cacheDir, now = Date.now }: RealReads) => {
  mkdirSync(cacheDir, { recursive: true, mode: 0o700 })
  const going = new Map<string, Promise<Kept | Response>>()
  return async (url: URL, read: Extract<Outward, { kind: 'read' }>, accept: string): Promise<Response> => {
    const token = url.hostname === 'api.github.com' ? `Bearer ${tokens.github}` : tokens.linear
    const ask = () =>
      network(url.href, {
        method: read.method,
        headers: { Authorization: token, Accept: accept, 'User-Agent': 'pr-review-local', ...(read.body === null ? {} : { 'Content-Type': 'application/json' }) },
        ...(read.body === null ? {} : { body: read.body }),
      })
    if (url.hostname === 'uploads.linear.app') return ask()
    const key = createHash('sha256').update(JSON.stringify([read.method, url.href, read.body, accept])).digest('hex')
    const file = path.join(cacheDir, `${key}.json`)
    const kept = existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as Kept) : null
    const answer = (found: Kept) => new Response(found.text, { status: 200, headers: { 'Content-Type': found.type } })
    if (kept && (AT_A_COMMIT.test(url.href) || now() - kept.at < FRESH_MS)) return answer(kept)
    const load = async () => {
      const response = await ask()
      if (!response.ok) return response
      const found: Kept = { at: now(), type: response.headers.get('content-type') ?? 'application/json', text: await response.text() }
      // A GraphQL error answers 200: it is passed on, but not kept.
      if (read.method === 'POST' && found.text.includes('"errors"')) return found
      writeFileSync(`${file}.tmp`, JSON.stringify(found), { mode: 0o600 })
      renameSync(`${file}.tmp`, file)
      return found
    }
    const work = going.get(key) ?? load().finally(() => going.delete(key))
    going.set(key, work)
    const found = await work
    return found instanceof Response ? found.clone() : answer(found)
  }
}

// Read once at the start, before the fakes go on the path. The tokens stay in this process: not in the environment, the data folder or a child.
export const readTokens = (env: Record<string, string | undefined>): Tokens => {
  const github = execFileSync(env.PR_REVIEW_SANDBOX_GH ?? 'gh', ['auth', 'token'], { encoding: 'utf8' }).trim()
  const config = JSON.parse(readFileSync(env.PR_REVIEW_SANDBOX_LINEAR_CONFIG ?? '', 'utf8')) as { linearApiKey?: string }
  if (!github || !config.linearApiKey) throw new Error('Real reads need a GitHub login and the Linear key of the app')
  return { github, linear: config.linearApiKey }
}
