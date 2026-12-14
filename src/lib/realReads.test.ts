import { mkdtempSync, readdirSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { readOnlyFetch } from '../../server/sandbox/prepare.ts'
import { outwardOf, realReads } from '../../server/sandbox/realReads.ts'

const GITHUB = 'https://api.github.com'
const LINEAR = 'https://api.linear.app/graphql'
const graphql = (query: string, more = {}) => ({ method: 'POST', body: JSON.stringify({ query, ...more }) })

const preview = (answer: () => Response = () => new Response('{"real":true}', { headers: { 'Content-Type': 'application/json' } })) => {
  const root = mkdtempSync(path.join(tmpdir(), 'reads-'))
  const sent: { url: string; method: string; auth: string | null; body: unknown }[] = []
  let at = 0
  const network: typeof fetch = async (input, init) => {
    sent.push({ url: String(input), method: init?.method ?? 'GET', auth: new Headers(init?.headers).get('authorization'), body: init?.body ?? null })
    return answer()
  }
  const call = readOnlyFetch(root, realReads({ network, tokens: { github: 'real-github', linear: 'real-linear' }, cacheDir: path.join(root, 'reads'), now: () => at }))
  return { root, call, sent, later: (ms: number) => (at += ms), log: () => readFileSync(path.join(root, 'outward.jsonl'), 'utf8') }
}

const WRITES: [string, string, RequestInit][] = [
  ['a merge', `${GITHUB}/repos/a/b/pulls/1/merge`, { method: 'PUT', body: '{}' }],
  ['closing a PR', `${GITHUB}/repos/a/b/pulls/1`, { method: 'PATCH', body: '{"state":"closed"}' }],
  ['a comment', `${GITHUB}/repos/a/b/issues/1/comments`, { method: 'POST', body: '{"body":"hi"}' }],
  ['deleting a branch', `${GITHUB}/repos/a/b/git/refs/heads/x`, { method: 'DELETE' }],
  ['a lower-case method', `${GITHUB}/repos/a/b/git/refs/heads/x`, { method: 'delete' }],
  ['a GET with a body', `${GITHUB}/repos/a/b`, { method: 'GET', body: 'x' }],
  ['marking ready', `${GITHUB}/graphql`, graphql('mutation { markPullRequestReadyForReview(input: { pullRequestId: "x" }) { pullRequest { isDraft } } }')],
  ['a query followed by a mutation', `${GITHUB}/graphql`, graphql('query A { viewer { login } } mutation B { x }', { operationName: 'B' })],
  ['a mutation behind a comment', `${GITHUB}/graphql`, graphql('# query\nmutation { x }')],
  ['a ticket move', LINEAR, graphql('mutation($id: String!) { issueUpdate(id: $id, input: {}) { success } }')],
  ['a ticket comment', LINEAR, graphql('mutation { commentCreate(input: {}) { success } }')],
  ['a body that is no JSON', LINEAR, { method: 'POST', body: 'mutation' }],
  ['a Linear GET', `${LINEAR}?query=mutation`, {}],
  ['plain http', 'http://api.github.com/repos/a/b', {}],
  ['another port', 'https://api.github.com:8443/repos/a/b', {}],
]

describe('no write leaves the preview that reads the real GitHub and Linear', () => {
  it.each(WRITES)('%s stays here', async (_name, url, init) => {
    const { call, sent, log } = preview()
    await call(url, init)
    expect(sent).toEqual([])
    expect(log()).toContain('"faked write"')
  })

  it.each(['https://slack.com/api/chat.postMessage', 'https://hooks.slack.com/services/x', 'https://api.github.com.evil.example/repos'])('%s is not reached at all, not even to read', async (url) => {
    const { call, sent } = preview()
    await expect(call(url, { method: 'POST', body: '{}' })).rejects.toThrow('does not let the app reach')
    await expect(call(url)).rejects.toThrow('does not let the app reach')
    expect(sent).toEqual([])
  })

  it('reads the method of a Request object too', async () => {
    const { call, sent } = preview()
    await call(new Request(`${GITHUB}/repos/a/b/pulls/1/merge`, { method: 'PUT' }))
    expect(sent).toEqual([])
  })

  it('answers a faked write as the real one would, so the page goes on', async () => {
    const { call } = preview()
    expect(await (await call(`${GITHUB}/repos/a/b/pulls/1/merge`, { method: 'PUT', body: '{}' })).json()).toMatchObject({ merged: true })
    expect(await (await call(LINEAR, graphql('mutation { issueUpdate(id: "x") { success } }'))).json()).toEqual({ data: { issueUpdate: { success: true } } })
  })
})

describe('reads are real', () => {
  it('asks with the real token, whatever the app sent', async () => {
    const { call, sent } = preview()
    expect(await (await call(`${GITHUB}/repos/a/b/pulls/1`, { headers: { Authorization: 'Bearer sandbox-token' } })).json()).toEqual({ real: true })
    await call(LINEAR, graphql('query { viewer { id } }', { operationName: 'X' }))
    expect(sent.map((one) => [one.method, one.auth])).toEqual([
      ['GET', 'Bearer real-github'],
      ['POST', 'real-linear'],
    ])
    expect(JSON.parse(sent[1].body as string)).toEqual({ query: 'query { viewer { id } }', variables: {} })
  })

  it('asks once for ten minutes, and keeps no token on disk', async () => {
    const { call, sent, later, root } = preview()
    await Promise.all([call(`${GITHUB}/repos/a/b/pulls/1`), call(`${GITHUB}/repos/a/b/pulls/1`)])
    await call(`${GITHUB}/repos/a/b/pulls/1`)
    expect(sent).toHaveLength(1)
    later(11 * 60_000)
    await call(`${GITHUB}/repos/a/b/pulls/1`)
    expect(sent).toHaveLength(2)
    for (const name of readdirSync(path.join(root, 'reads'))) expect(readFileSync(path.join(root, 'reads', name), 'utf8')).not.toContain('real-')
  })

  it('passes a refusal on and does not keep it', async () => {
    const { call, sent } = preview(() => new Response('{}', { status: 404 }))
    expect((await call(`${GITHUB}/repos/a/b/pulls/9`)).status).toBe(404)
    await call(`${GITHUB}/repos/a/b/pulls/9`)
    expect(sent).toHaveLength(2)
  })

  it('counts a search for a title with the word mutation as a write: rather no answer than a leak', () => {
    expect(outwardOf({ url: new URL(`${GITHUB}/graphql`), method: 'POST', body: JSON.stringify({ query: 'query { search(query: "mutation") { nodes { id } } }' }) }).kind).toBe('write')
  })
})
