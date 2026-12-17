import { describe, expect, it } from 'vitest'
import { repoLinkResolver } from './repoLinks'

const resolve = repoLinkResolver({
  ref: 'anchor-g/mono#15306',
  sha: 'abc123',
  filePath: 'features/team-contacts-sync/specs.md',
  changedPaths: new Set(['features/team-contacts-sync/plan.md', 'go/specs/x/work-split.md']),
})!
const blob = (path: string) => `https://github.com/anchor-g/mono/blob/abc123/${path}`

describe('links in a repo markdown file read from a PR', () => {
  it('resolves ../ against the file folder and links to GitHub at the PR head', () => {
    expect(resolve('../../go/specs/20261216-112940-team-contacts-sync/work-split.md', 'a')).toEqual({
      href: blob('go/specs/20261216-112940-team-contacts-sync/work-split.md'),
    })
  })

  it('resolves ./ and bare names next to the file', () => {
    expect(resolve('./notes.md', 'a')).toEqual({ href: blob('features/team-contacts-sync/notes.md') })
    expect(resolve('notes.md', 'a')).toEqual({ href: blob('features/team-contacts-sync/notes.md') })
  })

  it('treats a leading slash as the repo root', () => {
    expect(resolve('/README.md', 'a')).toEqual({ href: blob('README.md') })
  })

  it('keeps the anchor', () => {
    expect(resolve('../other/doc.md#step-2', 'a')).toEqual({ href: `${blob('features/other/doc.md')}#step-2` })
  })

  it('opens a file the PR changes inside the app, keeping a GitHub href for new tabs', () => {
    expect(resolve('plan.md#top', 'a')).toEqual({ href: `${blob('features/team-contacts-sync/plan.md')}#top`, file: 'features/team-contacts-sync/plan.md' })
    expect(resolve('../../go/specs/x/work-split.md', 'a')).toEqual({ href: blob('go/specs/x/work-split.md'), file: 'go/specs/x/work-split.md' })
  })

  it('loads relative images raw from GitHub at the PR head', () => {
    expect(resolve('img/flow.png', 'img')).toEqual({ href: 'https://github.com/anchor-g/mono/raw/abc123/features/team-contacts-sync/img/flow.png' })
  })

  it('leaves absolute links, mailto, protocol-relative and in-page anchors alone', () => {
    for (const href of ['https://example.com/a', 'http://x.y', 'mailto:a@b.c', '//cdn.x/y.png', '#section', '']) expect(resolve(href, 'a')).toBeNull()
  })

  it('never climbs above the repo root', () => {
    expect(resolve('../../../../README.md', 'a')).toEqual({ href: blob('README.md') })
  })

  it('matches encoded names to changed files and keeps the URL encoded', () => {
    const spaced = repoLinkResolver({ ref: 'o/r#1', sha: 's', filePath: 'docs/a.md', changedPaths: new Set(['docs/my file.md']) })!
    expect(spaced('my%20file.md', 'a')).toEqual({ href: 'https://github.com/o/r/blob/s/docs/my%20file.md', file: 'docs/my file.md' })
  })

  it('drops a query string from the path', () => {
    expect(resolve('diagram.svg?raw=true', 'img')).toEqual({ href: 'https://github.com/anchor-g/mono/raw/abc123/features/team-contacts-sync/diagram.svg' })
  })

  it('gives no resolver when the PR ref is not owner/repo#n', () => {
    expect(repoLinkResolver({ ref: 'nonsense', sha: 's', filePath: 'a.md', changedPaths: new Set() })).toBeUndefined()
  })
})
