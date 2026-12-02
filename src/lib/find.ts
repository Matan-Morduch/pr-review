const SKIP = 'script, style, textarea, input, select, [hidden], .find-bar, .gutter, .sign, .toast'
const BLOCK = '.code, .chat-text, .comment-card-text, .hunk-text, .fold-row, p, li, td, th, h1, h2, h3, dt, dd, pre, summary, button, label'

interface Piece {
  node: Text
  start: number
}

export const findRanges = (root: Element, query: string, limit = 2000): Range[] => {
  const needle = query.toLowerCase()
  if (!needle) return []
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
    acceptNode: (node) => {
      if (node instanceof Element) return node.matches(SKIP) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_SKIP
      return node.nodeValue ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP
    },
  })
  const pieces: Piece[] = []
  let haystack = ''
  let lastBlock: Element | null = null
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = node as Text
    const block = text.parentElement?.closest(BLOCK) ?? text.parentElement
    if (block !== lastBlock && haystack) haystack += '\n'
    lastBlock = block ?? null
    pieces.push({ node: text, start: haystack.length })
    haystack += text.data.toLowerCase()
  }
  const locate = (offset: number, isEnd: boolean): [Text, number] | null => {
    let low = 0
    let high = pieces.length - 1
    while (low < high) {
      const middle = (low + high + 1) >> 1
      if (pieces[middle].start <= offset) low = middle
      else high = middle - 1
    }
    let piece = pieces[low]
    if (isEnd && offset === piece.start && low > 0) piece = pieces[low - 1]
    const local = offset - piece.start
    return local >= 0 && local <= piece.node.data.length ? [piece.node, local] : null
  }
  const ranges: Range[] = []
  for (let at = haystack.indexOf(needle); at !== -1 && ranges.length < limit; at = haystack.indexOf(needle, at + needle.length)) {
    const start = locate(at, false)
    const end = locate(at + needle.length, true)
    if (!start || !end) continue
    const range = document.createRange()
    range.setStart(start[0], start[1])
    range.setEnd(end[0], end[1])
    ranges.push(range)
  }
  return ranges
}

interface HighlightRegistry {
  set: (name: string, highlight: unknown) => void
  delete: (name: string) => void
}

const registry = (): HighlightRegistry | null =>
  typeof CSS !== 'undefined' && 'highlights' in CSS && typeof Highlight !== 'undefined'
    ? (CSS.highlights as unknown as HighlightRegistry)
    : null

export const canHighlight = () => registry() !== null

export const paintFind = (ranges: Range[], current: number) => {
  const highlights = registry()
  if (!highlights) return
  highlights.set('find', new Highlight(...ranges.filter((_range, position) => position !== current)))
  if (ranges[current]) highlights.set('find-current', new Highlight(ranges[current]))
  else highlights.delete('find-current')
}

export const clearFind = () => {
  const highlights = registry()
  highlights?.delete('find')
  highlights?.delete('find-current')
}

export const revealRange = (range: Range) => {
  const box = range.getBoundingClientRect()
  if (box.width === 0 && box.height === 0) return
  const margin = 160
  if (box.top >= margin && box.bottom <= window.innerHeight - margin) return
  window.scrollTo(0, window.scrollY + box.top - window.innerHeight / 2)
}
