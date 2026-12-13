import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { execute, parseQuery } from '../../server/sandbox/graphql.ts'
import { sandboxEnv, sandboxFetch, sandboxRoot } from '../../server/sandbox/prepare.ts'
import type { World } from '../../server/sandbox/world.ts'

const world: World = {
  viewer: 'alex',
  viewerName: 'Alex Reviewer',
  people: ['Dana Frontend'],
  tickets: [
    { id: 'ANCR-1', title: 'Parent', state: 'In Progress', prs: ['anchor-g/mono#7'] },
    { id: 'ANCR-2', title: 'Child', state: 'Todo', parent: 'ANCR-1', labels: ['Bug'] },
  ],
  prs: [
    { repo: 'anchor-g/mono', number: 7, title: 'First [ANCR-1]', state: 'OPEN', base: 'master', head: 'one', sha: 'a'.repeat(40), draft: true, files: [{ path: 'a.go', status: 'added', patch: '@@ -0,0 +1,2 @@\n+one\n+two', content: 'one\ntwo\n' }] },
    { repo: 'anchor-g/mono', number: 8, title: 'Second [ANCR-2]', state: 'OPEN', base: 'one', head: 'two', sha: 'b'.repeat(40), behindParent: true },
  ],
}
const sandbox = () => {
  const root = mkdtempSync(path.join(tmpdir(), 'sandbox-'))
  writeFileSync(path.join(root, 'world.json'), JSON.stringify(world))
  writeFileSync(path.join(root, 'outward.jsonl'), '')
  const call = sandboxFetch(root)
  const ask = async (url: string, init?: RequestInit) => (await call(url, init)).json()
  const graphql = (url: string, query: string, variables = {}) => ask(url, { method: 'POST', body: JSON.stringify({ query, variables }) })
  return {
    root,
    call,
    ask,
    github: (query: string) => graphql('https://api.github.com/graphql', query),
    linear: (query: string, variables = {}) => graphql('https://api.linear.app/graphql', query, variables),
    log: () => readFileSync(path.join(root, 'outward.jsonl'), 'utf8'),
  }
}

describe('the query reader', () => {
  it('reads aliases, arguments, variables and fragments', () => {
    const parsed = parseQuery('query($id: String!) { one: issue(id: $id, first: 2) { ...F child { ... on Issue { name } } } } fragment F on Issue { id }', { id: 'X' })
    const asked: unknown[] = []
    const issue = (args: Record<string, unknown>) => {
      asked.push(args)
      return { id: 'X', child: { name: 'c', hidden: 1 } }
    }
    expect(execute(parsed.fields, { issue }, parsed.fragments)).toEqual({ one: { id: 'X', child: { name: 'c' } } })
    expect(asked).toEqual([{ id: 'X', first: 2 }])
  })
})

describe('the sandbox keeps everything inside', () => {
  it('refuses a data folder outside the sandbox', () => {
    expect(sandboxRoot({})).toBeNull()
    expect(sandboxRoot({ PR_REVIEW_SANDBOX: '/tmp/s', PR_REVIEW_DATA_DIR: '/tmp/s/data' })).toBe('/tmp/s')
    expect(() => sandboxRoot({ PR_REVIEW_SANDBOX: '/tmp/s' })).toThrow('inside')
    expect(() => sandboxRoot({ PR_REVIEW_SANDBOX: '/tmp/s', PR_REVIEW_DATA_DIR: '/home/me/pr-review/data' })).toThrow('inside')
    expect(() => sandboxRoot({ PR_REVIEW_SANDBOX: '/tmp/s', PR_REVIEW_DATA_DIR: '/tmp/s2/data' })).toThrow('inside')
  })

  it('drops credentials and puts the fakes first', () => {
    const env = sandboxEnv({ GH_TOKEN: 'x', ANTHROPIC_API_KEY: 'x', SSH_AUTH_SOCK: 'x', LANG: 'C', HOME: '/home/me', PATH: '/home/me/.local/bin' }, '/tmp/s', '/app/sandbox/bin', '/opt/node')
    expect(env).toMatchObject({ LANG: 'C', HOME: '/tmp/s/home/server', PATH: '/app/sandbox/bin:/opt/node:/usr/bin:/bin' })
    expect(env).not.toHaveProperty('GH_TOKEN')
    expect(env).not.toHaveProperty('ANTHROPIC_API_KEY')
    expect(env).not.toHaveProperty('SSH_AUTH_SOCK')
  })

  it('answers only for GitHub and Linear', async () => {
    const { call, log } = sandbox()
    await expect(call('https://slack.com/api/chat.postMessage', { method: 'POST' })).rejects.toThrow('does not let the app reach slack.com')
    expect(log()).toContain('"blocked"')
  })

  it('runs an ssh command here, with the fakes and a made-up home, also in a login shell', () => {
    const { root } = sandbox()
    const bin = path.resolve('sandbox/bin')
    const env = { ...sandboxEnv({ LANG: 'C' }, root, bin, path.dirname(process.execPath)), PR_REVIEW_SANDBOX: root }
    const ran = spawnSync(path.join(bin, 'ssh'), ['-o', 'BatchMode=yes', 'dev-vm', "bash -lc 'echo $HOME; command -v gh herdr claude ssh; gh auth token; echo hi | claude -p --session-id abc'"], { encoding: 'utf8', env })
    const lines = ran.stdout.split('\n')
    expect(lines[0]).toBe(path.join(root, 'home', 'dev-vm'))
    expect(lines.slice(1, 5)).toEqual(['gh', 'herdr', 'claude', 'ssh'].map((name) => path.join(bin, name)))
    expect(lines[5]).toBe('sandbox-token')
    expect(ran.stdout).toContain('"subtype":"success"')
  })
})

describe('the made-up GitHub and Linear', () => {
  it('answers pull requests, files and the compare of a stacked PR', async () => {
    const { ask, github } = sandbox()
    const query = 'query { viewer { login } s0: search(query: "repo:anchor-g/mono is:pr author:@me in:title ANCR-1", type: ISSUE, first: 100) { nodes { ...F } } } fragment F on PullRequest { number isDraft }'
    expect(await github(query)).toEqual({ data: { viewer: { login: 'alex' }, s0: { nodes: [{ number: 7, isDraft: true }] } } })
    expect(await ask('https://api.github.com/repos/anchor-g/mono/pulls/7/files?per_page=100&page=1')).toMatchObject([{ filename: 'a.go', additions: 2, deletions: 0 }])
    expect(await ask(`https://api.github.com/repos/anchor-g/mono/compare/${'a'.repeat(40)}...${'b'.repeat(40)}`)).toMatchObject({ behind_by: 2 })
  })

  it('merges inside the sandbox only, moves the child to the base and logs the write', async () => {
    const { ask, log } = sandbox()
    await ask('https://api.github.com/repos/anchor-g/mono/pulls/7/merge', { method: 'PUT', body: '{}' })
    expect(await ask('https://api.github.com/repos/anchor-g/mono/pulls/7')).toMatchObject({ merged: true, state: 'closed' })
    expect(await ask('https://api.github.com/repos/anchor-g/mono/pulls/8')).toMatchObject({ base: { ref: 'master' } })
    expect(log()).toContain('"action":"merge"')
  })

  it('moves a ticket', async () => {
    const { linear, log } = sandbox()
    const { data } = await linear('query($id: String!) { issue(id: $id) { children(first: 10) { nodes { identifier state { name } } } } }', { id: 'ANCR-1' })
    expect(data.issue.children.nodes).toEqual([{ identifier: 'ANCR-2', state: { name: 'Todo' } }])
    await linear('mutation($id: String!, $stateId: String!) { issueUpdate(id: $id, input: { stateId: $stateId }) { success } }', { id: 'issue-ANCR-2', stateId: 'st-done' })
    expect((await linear('query { issue(id: "ANCR-2") { state { name } } }')).data.issue.state.name).toBe('Done')
    expect(log()).toContain('issueUpdate')
  })
})
