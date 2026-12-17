import { marked, type Token, type Tokens } from 'marked'
import { hashText, type PlanFiles, type ReviewPart } from './planReview'
import type { DesignBoard, Slice } from './work'

export type DocId = 'spec' | 'plan' | 'tasks' | 'split' | 'slices' | 'design'
export type BlockKind = 'heading' | 'paragraph' | 'item' | 'head' | 'row' | 'code' | 'quote' | 'html' | 'rule' | 'board' | 'slice'
export type Align = 'left' | 'center' | 'right' | null

export interface Block {
  doc: DocId
  // Unique in its document, stable while the words and their order stay: a URL can name it.
  key: string
  index: number
  copy: number
  kind: BlockKind
  md: string
  text: string
  print: string
  commentable: boolean
  depth: number
  level?: number
  cells?: string[]
  align?: Align[]
  table?: number
  board?: string
  slice?: string
}

export const DOCS_OF: Record<ReviewPart, DocId[]> = { spec: ['spec'], design: ['design'], tasks: ['plan', 'tasks'], split: ['slices', 'split'] }
export const DOC_FILE: Record<DocId, string> = { spec: 'spec.md', plan: 'plan.md', tasks: 'tasks.md', split: 'work-split.md', slices: 'the slices', design: 'the design boards' }

const MARKER = /^\s*([-*+]|\d+[.)])\s+(\[[ xX]\]\s+)?/
const plain = (text: string) =>
  text
    .replace(/\s+/g, ' ')
    .trim()

type Draft = Omit<Block, 'doc' | 'key' | 'index' | 'copy' | 'print' | 'commentable' | 'depth'> & { depth?: number; commentable?: boolean }

const itemDrafts = (list: Tokens.List, depth: number): Draft[] =>
  list.items.flatMap((item, at) => {
    const own = item.tokens.filter((token) => token.type !== 'list' && token.type !== 'checkbox')
    const nested = item.tokens.filter((token): token is Tokens.List => token.type === 'list')
    const words = own.map((token) => token.raw).join('').trim()
    const marker = list.ordered ? `${Number(list.start || 1) + at}.` : '-'
    const box = item.task ? (item.checked ? '[x] ' : '[ ] ') : ''
    return [{ kind: 'item' as const, md: `${marker} ${box}${words}`, text: plain(words), depth }, ...nested.flatMap((inner) => itemDrafts(inner, depth + 1))]
  })

const draftsOf = (token: Token, table: () => number): Draft[] => {
  switch (token.type) {
    case 'heading':
      return [{ kind: 'heading', md: token.raw.trim(), text: plain((token as Tokens.Heading).text), level: (token as Tokens.Heading).depth }]
    case 'paragraph':
      return [{ kind: 'paragraph', md: token.raw.trim(), text: plain(token.raw) }]
    case 'list':
      return itemDrafts(token as Tokens.List, 0)
    case 'table': {
      const found = token as Tokens.Table
      const id = table()
      const align = found.align as Align[]
      const cellsOf = (cells: Tokens.TableCell[]) => cells.map((cell) => cell.text)
      return [
        { kind: 'head', md: '', text: plain(cellsOf(found.header).join(' | ')), cells: cellsOf(found.header), align, table: id },
        ...found.rows.map((row) => ({ kind: 'row' as const, md: '', text: plain(cellsOf(row).join(' | ')), cells: cellsOf(row), align, table: id })),
      ]
    }
    case 'code':
      return [{ kind: 'code', md: token.raw.trim(), text: plain((token as Tokens.Code).text) }]
    case 'blockquote':
      return [{ kind: 'quote', md: token.raw.trim(), text: plain((token as Tokens.Blockquote).text) }]
    case 'html':
      return token.raw.trim() ? [{ kind: 'html', md: token.raw.trim(), text: plain(token.raw) }] : []
    case 'hr':
      return [{ kind: 'rule', md: '---', text: '', commentable: false }]
    default:
      return []
  }
}

const finish = (doc: DocId, drafts: Draft[]): Block[] => {
  const seen = new Map<string, number>()
  return drafts.map((draft, index) => {
    const anchorText = draft.kind === 'item' ? draft.text.replace(MARKER, '') : draft.text
    const print = hashText(`${draft.kind === 'head' ? 'row' : draft.kind}\n${anchorText}`)
    const copy = seen.get(print) ?? 0
    seen.set(print, copy + 1)
    return { ...draft, doc, index, copy, print, key: `${doc}-${print.slice(0, 10)}${copy > 0 ? `-${copy}` : ''}`, depth: draft.depth ?? 0, commentable: draft.commentable ?? true }
  })
}

export const splitMarkdown = (doc: DocId, text: string): Block[] => {
  if (!text.trim()) return []
  let tables = 0
  return finish(
    doc,
    marked.lexer(text, { gfm: true }).flatMap((token) => draftsOf(token, () => tables++)),
  )
}

export const boardBlocks = (boards: readonly DesignBoard[]): Block[] => finish('design', boards.map((board) => ({ kind: 'board', md: '', text: plain(board.title || board.name), board: board.name })))

export const sliceBlocks = (slices: readonly Slice[]): Block[] =>
  finish(
    'slices',
    slices.map((slice) => ({ kind: 'slice', md: '', text: plain(`${slice.id} ${slice.title}${slice.dependsOn.length > 0 ? ` · needs ${slice.dependsOn.join(', ')}` : ''}`), slice: slice.id })),
  )

export const blocksOfDoc = (doc: DocId, files: PlanFiles, parts: { design: readonly DesignBoard[]; slices: readonly Slice[] }): Block[] =>
  doc === 'design' ? boardBlocks(parts.design) : doc === 'slices' ? sliceBlocks(parts.slices) : splitMarkdown(doc, files[doc])

export const blocksOfPart = (part: ReviewPart, files: PlanFiles, parts: { design: readonly DesignBoard[]; slices: readonly Slice[] }): Block[] => DOCS_OF[part].flatMap((doc) => blocksOfDoc(doc, files, parts))

export interface Anchor {
  doc: DocId
  print: string
  quote: string
  index: number
  copy: number
}

const MAX_QUOTE = 600

export const anchorOf = (block: Block): Anchor => ({ doc: block.doc, print: block.print, quote: block.text.slice(0, MAX_QUOTE), index: block.index, copy: block.copy })

export type Located = { state: 'current'; key: string; index: number } | { state: 'outdated'; near: string | null }

const words = (text: string) => new Set(text.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((word) => word.length > 1))
const likeness = (one: string, other: string) => {
  const left = words(one)
  const right = words(other)
  if (left.size === 0 || right.size === 0) return 0
  const shared = [...left].filter((word) => right.has(word)).length
  return shared / (left.size + right.size - shared)
}
const NEAR_ENOUGH = 0.5

export const locate = (anchor: Anchor, blocks: readonly Block[]): Located => {
  const mine = blocks.filter((block) => block.doc === anchor.doc && block.commentable)
  const same = mine.filter((block) => block.print === anchor.print)
  if (same.length > 0) {
    const best = same.reduce((picked, block) => (Math.abs(block.index - anchor.index) < Math.abs(picked.index - anchor.index) ? block : picked))
    return { state: 'current', key: best.key, index: best.index }
  }
  const near = mine
    .map((block) => ({ block, score: likeness(anchor.quote, block.text) }))
    .filter((entry) => entry.score >= NEAR_ENOUGH)
    .sort((left, right) => right.score - left.score || Math.abs(left.block.index - anchor.index) - Math.abs(right.block.index - anchor.index))[0]
  return { state: 'outdated', near: near?.block.key ?? null }
}

export const changedRows = (blocks: readonly Block[], seen: readonly string[] | undefined): Set<string> => {
  if (!seen) return new Set()
  const known = new Set(seen)
  return new Set(blocks.filter((block) => block.commentable && !known.has(block.print)).map((block) => block.key))
}

export const rowPrints = (blocks: readonly Block[]): string[] => [...new Set(blocks.filter((block) => block.commentable).map((block) => block.print))]
