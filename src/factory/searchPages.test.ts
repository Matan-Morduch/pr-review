import { describe, expect, it } from 'vitest'
import { allResults, olderPages, searchField, type SearchPage } from '../../server/searchPages.ts'
import { parseQuery } from '../../server/sandbox/graphql.ts'

interface Pr {
  id: string
  text?: string
}
const PER_PAGE = 100

// Open PRs as GitHub gives them: a hundred at a time, the last changed one first.
const github = (count: number) => {
  let prs: Pr[] = Array.from({ length: count }, (_, at) => ({ id: `#${count - at}` }))
  const asked: string[] = []
  const page = (after: string | null): SearchPage<Pr> => {
    const from = Number(after ?? 0)
    const more = from + PER_PAGE < Math.min(prs.length, 1000)
    return { issueCount: prs.length, pageInfo: { hasNextPage: more, endCursor: more ? String(from + PER_PAGE) : null }, nodes: prs.slice(from, from + PER_PAGE) }
  }
  return {
    first: () => page(null),
    ask: async (after: string) => {
      asked.push(after)
      return page(after)
    },
    asked,
    change: (id: string, text: string) => (prs = [{ id, text }, ...prs.filter((pr) => pr.id !== id)]),
    close: (id: string) => (prs = prs.filter((pr) => pr.id !== id)),
    open: (id: string) => (prs = [{ id }, ...prs]),
  }
}

describe('all results of a search', () => {
  it('asks nothing more when they fit on one page', async () => {
    const hub = github(88)
    const read = allResults<Pr>((pr) => pr.id, hub.ask)
    expect(await read(hub.first())).toHaveLength(88)
    expect(hub.asked).toEqual([])
  })

  it('has the oldest one too, and does not ask for it again every minute', async () => {
    const hub = github(286)
    const read = allResults<Pr>((pr) => pr.id, hub.ask)
    const found = await read(hub.first())
    expect(found).toHaveLength(286)
    expect(found.at(-1)?.id).toBe('#1')
    expect(hub.asked).toEqual(['100', '200'])
    hub.change('#3', 'a comment')
    const later = await read(hub.first())
    expect(later.find((pr) => pr.id === '#3')?.text).toBe('a comment')
    expect(later).toHaveLength(286)
    expect(hub.asked).toHaveLength(2)
  })

  it('a closed old one is gone at once, a new one is there at once', async () => {
    const hub = github(250)
    const read = allResults<Pr>((pr) => pr.id, hub.ask)
    await read(hub.first())
    hub.close('#2')
    expect((await read(hub.first())).map((pr) => pr.id)).not.toContain('#2')
    hub.open('#251')
    expect((await read(hub.first())).map((pr) => pr.id)).toContain('#251')
  })

  it('one that closed while another opened stays no longer than ten minutes', async () => {
    const hub = github(250)
    let now = 0
    const read = allResults<Pr>((pr) => pr.id, hub.ask, () => now)
    await read(hub.first())
    hub.close('#2')
    hub.open('#251')
    now = 10 * 60_000
    const found = (await read(hub.first())).map((pr) => pr.id)
    expect(found).not.toContain('#2')
    expect(found).toHaveLength(250)
  })

  it('never asks more than GitHub gives', async () => {
    const hub = github(3000)
    expect(await olderPages(hub.first(), hub.ask)).toHaveLength(900)
    expect(hub.asked).toHaveLength(9)
  })

  it('the question is one GitHub understands', () => {
    const [field] = parseQuery(`query { ${searchField('is:pr "x"', 'number', 'abc')} }`).fields
    expect(field).toMatchObject({ name: 'search', args: { query: 'is:pr "x"', after: 'abc', first: 100 } })
  })
})
