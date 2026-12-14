export interface SearchPage<T> {
  issueCount: number
  pageInfo: { hasNextPage: boolean; endCursor: string | null }
  nodes: (T | Record<string, never>)[]
}

const PAGE = 100
// GitHub gives no more than 1000 results of one search, so this is all of them.
const MOST_PAGES = 10

export const searchField = (query: string, fields: string, after: string | null = null, first = PAGE): string =>
  `search(query: ${JSON.stringify(query)}, type: ISSUE, first: ${first}${after === null ? '' : `, after: ${JSON.stringify(after)}`}) { issueCount pageInfo { hasNextPage endCursor } nodes { ${fields} } }`

const nodesOf = <T>(page: SearchPage<T>): T[] => page.nodes.filter((node): node is T => Object.keys(node as object).length > 0)

// The pages after the first one. GitHub gives a hundred at a time and says nothing about the rest.
export const olderPages = async <T>(first: SearchPage<T>, ask: (after: string) => Promise<SearchPage<T>>): Promise<T[]> => {
  const found: T[] = []
  let page = first
  for (let count = 1; count < MOST_PAGES && page.pageInfo.hasNextPage && page.pageInfo.endCursor; count += 1) {
    page = await ask(page.pageInfo.endCursor)
    found.push(...nodesOf(page))
  }
  return found
}

// A PR can move to another page between two requests. The first page is the newest reading of it.
export const joined = <T>(keyOf: (node: T) => string, ...lists: T[][]): T[] => {
  const found = new Map<string, T>()
  for (const node of lists.flat()) if (!found.has(keyOf(node))) found.set(keyOf(node), node)
  return [...found.values()]
}

const KEEP_OLDER_MS = 10 * 60_000

// For a search that is asked every minute, newest change first: whatever changes is on the first page, so the older pages are asked again only when the number of results does not fit them, or after ten minutes.
export const allResults = <T>(keyOf: (node: T) => string, ask: (after: string) => Promise<SearchPage<T>>, clock: () => number = Date.now) => {
  let kept: { at: number; count: number; nodes: T[] } | null = null
  return async (first: SearchPage<T>): Promise<T[]> => {
    const newest = nodesOf(first)
    if (!first.pageInfo.hasNextPage) {
      kept = null
      return newest
    }
    if (kept && kept.count === first.issueCount && clock() - kept.at < KEEP_OLDER_MS) {
      const all = joined(keyOf, newest, kept.nodes)
      if (all.length === first.issueCount) return all
    }
    const at = clock()
    const all = joined(keyOf, newest, await olderPages(first, ask))
    kept = { at, count: first.issueCount, nodes: all }
    return all
  }
}
