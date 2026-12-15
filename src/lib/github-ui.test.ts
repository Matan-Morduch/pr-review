import { describe, expect, it } from 'vitest'
import { parsePatch } from './diff'
import { highlightLines, languageFor } from './highlight'
import { timeAgo } from './time'
import { buildTimeline, countComments, type RawReviewComment } from './timeline'
import { buildTree, treeOrder } from './tree'
import { linkSymbols, symbolPattern } from '../review/sections'

describe('treeOrder', () => {
  it('lists files the way the file tree and GitHub do: a folder before the files beside it', () => {
    const paths = ['go/lint-ratchet.json', 'go/servers/mgmt-api/orchestratordata/store.go', 'go/servers/mgmt-api/account-records.go', 'README.md']
    expect(treeOrder(paths.map((path) => ({ path }))).map((index) => paths[index])).toEqual([
      'go/servers/mgmt-api/orchestratordata/store.go',
      'go/servers/mgmt-api/account-records.go',
      'go/lint-ratchet.json',
      'README.md',
    ])
  })
})

describe('buildTree', () => {
  const tree = buildTree(
    ['README.md', 'go/servers/billing/preview/a.go', 'go/servers/billing/preview/b.go', 'go/servers/x.go'].map(
      (path, index) => ({ path, index }),
    ),
  )

  it('nests folders, folders first, and joins single-child folder chains', () => {
    const shape = (nodes: typeof tree): unknown[] =>
      nodes.map((node) => (node.type === 'dir' ? [node.name, shape(node.children)] : node.name))
    expect(shape(tree)).toEqual([['go/servers', [['billing/preview', ['a.go', 'b.go']], 'x.go']], 'README.md'])
  })

  it('keeps the file index and full paths', () => {
    const go = tree[0]
    expect(go.path).toBe('go/servers')
    expect(tree[1]).toEqual({ type: 'file', name: 'README.md', path: 'README.md', index: 0 })
  })
})

describe('timeAgo', () => {
  const now = Date.parse('2026-11-25T12:00:00Z')
  it('speaks like GitHub', () => {
    expect(timeAgo('2026-11-25T11:59:40Z', now)).toBe('now')
    expect(timeAgo('2026-11-25T11:59:00Z', now)).toBe('1 minute ago')
    expect(timeAgo('2026-11-25T09:00:00Z', now)).toBe('3 hours ago')
    expect(timeAgo('2026-11-24T10:00:00Z', now)).toBe('yesterday')
    expect(timeAgo('2026-11-20T12:00:00Z', now)).toBe('5 days ago')
    expect(timeAgo('2026-09-03T12:00:00Z', now)).toBe('on Sep 3, 2026')
  })
})

// Shiki gives up on a line after 500 ms, which a busy machine reaches.
const NO_TIME_LIMIT = 0

describe('highlight', () => {
  const BLUE = 'color:#6CB6FF'
  const RED = 'color:#F47067'
  const htmlOf = async (code: string, language: string | null) => {
    const { lines } = parsePatch(`@@ -1 +1 @@\n+${code}`)
    return (await highlightLines(lines, language, NO_TIME_LIMIT)).get(0) ?? ''
  }

  it('maps paths to languages', () => {
    expect(languageFor('a/b/c.go')).toBe('go')
    expect(languageFor('x.test.tsx')).toBe('tsx')
    expect(languageFor('Makefile')).toBe('make')
    expect(languageFor('LICENSE')).toBeNull()
    expect(languageFor('a.unknownext')).toBeNull()
  })

  it('highlights every line once, old and new side separately, and escapes html', async () => {
    const { lines } = parsePatch('@@ -1,2 +1,2 @@\n package a\n-var x = "<b>"\n+var y = "<i>"')
    const html = await highlightLines(lines, 'go', NO_TIME_LIMIT)
    expect(html.size).toBe(3)
    expect(html.get(0)).toContain(RED)
    expect(html.get(1)).toContain('&lt;b&gt;')
    expect(html.get(2)).toContain('&lt;i&gt;')
    expect((await highlightLines(lines, null)).get(1)).toBe('var x = "&lt;b&gt;"')
  })

  it('colors Go the way GitHub does', async () => {
    expect(await htmlOf('\tr.PricingSetups = &setups', 'go')).toBe(
      `\tr.<span style="${BLUE}" data-nolink>PricingSetups</span> <span style="${BLUE}">=</span> <span style="${BLUE}">&amp;</span>setups`,
    )
    const signature = await htmlOf('func (r Drafts) PricingSetupOf(templateId string) *PricingSetup {', 'go')
    expect(signature).toContain(`<span style="${RED}">func</span>`)
    expect(signature).toContain(`<span style="${BLUE}">PricingSetupOf</span>`)
    expect(signature).toContain('(templateId string) ')
    expect(await htmlOf('\treturn optional.TypeOf(setup.Clone())', 'go')).toBe(
      `\t<span style="${RED}">return</span> optional.<span style="${BLUE}">TypeOf</span>(setup.<span style="${BLUE}">Clone</span>())`,
    )
  })
})

describe('member names are not links', () => {
  const pattern = symbolPattern(['ServiceKey'])!
  const linkedLine = async (code: string[], language: string, line: number) => {
    const { lines } = parsePatch(`@@ -0,0 +1,${code.length} @@\n${code.map((text) => `+${text}`).join('\n')}`)
    return linkSymbols((await highlightLines(lines, language, NO_TIME_LIMIT)).get(line) ?? '', pattern)
  }
  const links = (html: string) => html.split('class="drill"').length - 1

  it('links the type but not the Go struct field of the same name', async () => {
    const html = await linkedLine(['type LastAdjustment struct {', '\tServiceKey ServiceKey `json:"serviceKey"`', '}'], 'go', 1)
    expect(links(html)).toBe(1)
    expect(html).toContain('data-nolink>ServiceKey</span>')
    expect(html.indexOf('data-nolink')).toBeLessThan(html.indexOf('class="drill"'))
  })

  it('does not link a Go field access, but links a conversion to the type', async () => {
    expect(links(await linkedLine(['func f() {', '\tx := a.ServiceKey', '}'], 'go', 1))).toBe(0)
    expect(links(await linkedLine(['func f() {', '\tx := ServiceKey(raw)', '}'], 'go', 1))).toBe(1)
  })

  it('links the type but not the TypeScript member or object key of the same name', async () => {
    expect(links(await linkedLine(['interface A {', '  ServiceKey: ServiceKey', '}'], 'typescript', 1))).toBe(1)
    expect(links(await linkedLine(['const a = {', '  ServiceKey: 1,', '}'], 'typescript', 1))).toBe(0)
    expect(links(await linkedLine(['const b = a.ServiceKey'], 'typescript', 0))).toBe(0)
    expect(links(await linkedLine(['const c: ServiceKey = make()'], 'typescript', 0))).toBe(1)
  })
})

describe('buildTimeline', () => {
  const user = { login: 'ann', avatar_url: 'a.png' }
  const reviewComment = (over: Partial<RawReviewComment>): RawReviewComment => ({
    id: 1,
    user,
    created_at: '2026-01-02T00:00:00Z',
    body_html: '<p>x</p>',
    html_url: 'u',
    path: 'a.go',
    line: 5,
    original_line: 5,
    position: 3,
    diff_hunk: '@@ -1 +1 @@\n+a',
    pull_request_review_id: 10,
    ...over,
  })
  const commit = (sha: string, date: string) => ({
    sha,
    html_url: 'c',
    commit: { message: `${sha} title\n\nbody`, author: { name: 'Ann', date } },
    author: null,
  })

  const items = buildTimeline({
    comments: [{ id: 7, user, created_at: '2026-01-03T00:00:00Z', body_html: '<p>hi</p>', html_url: 'u' }],
    reviews: [
      { id: 10, user, state: 'CHANGES_REQUESTED', submitted_at: '2026-01-02T00:00:01Z', body_html: '', html_url: 'r' },
      { id: 11, user, state: 'COMMENTED', submitted_at: '2026-01-02T01:00:00Z', body_html: '', html_url: 'r' },
      { id: 12, user, state: 'PENDING', submitted_at: null, html_url: 'r' },
      { id: 13, user: null, state: 'APPROVED', submitted_at: '2026-01-05T00:00:00Z', html_url: 'r' },
    ],
    reviewComments: [
      reviewComment({ id: 2, in_reply_to_id: 1, pull_request_review_id: 11, created_at: '2026-01-02T01:00:00Z' }),
      reviewComment({ id: 1 }),
      reviewComment({ id: 3, pull_request_review_id: null, position: null, line: null, original_line: 9 }),
    ],
    commits: [commit('aaa', '2026-01-01T00:00:00Z'), commit('bbb', '2026-01-01T00:01:00Z'), commit('ccc', '2026-01-04T00:00:00Z')],
  })

  it('orders by time and groups neighbouring commits', () => {
    expect(items.map((item) => (item.kind === 'commits' ? item.commits.map((entry) => entry.sha) : item.kind))).toEqual([
      ['aaa', 'bbb'],
      'review',
      'review',
      'comment',
      ['ccc'],
      'review',
    ])
  })

  it('threads replies under their root and drops empty or pending reviews', () => {
    const [, orphan, requested, , , approved] = items
    expect(requested).toMatchObject({ state: 'CHANGES_REQUESTED', threads: [{ id: 1, line: 5, outdated: false }] })
    expect(requested.kind === 'review' && requested.threads[0].comments.map((entry) => entry.id)).toEqual([1, 2])
    expect(orphan).toMatchObject({ state: 'COMMENTED', threads: [{ id: 3, line: 9, outdated: true }] })
    expect(approved).toMatchObject({ state: 'APPROVED', author: { login: 'ghost' } })
    expect(items.some((item) => item.kind === 'review' && item.id === 11)).toBe(false)
  })

  it('uses the git author name when the commit has no GitHub user, and only the title line', () => {
    const first = items[0]
    expect(first.kind === 'commits' && first.commits[0]).toMatchObject({ title: 'aaa title', author: { login: 'Ann' } })
  })

  it('counts comments like the tab badge', () => {
    expect(countComments(items)).toBe(4)
  })
})
