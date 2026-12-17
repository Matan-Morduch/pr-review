import { describe, expect, it } from 'vitest'
import { boardBlocks, changedRows, type Anchor, anchorOf, blocksOfPart, locate, sliceBlocks, splitMarkdown } from './planBlocks'
import type { DesignBoard, Slice } from './work'

const DOC = [
  '# Resend all',
  '',
  'One click resends every overdue invoice.',
  'It never sends twice.',
  '',
  '- Admins only',
  '- Up to 100',
  '  - in batches of 20',
  '- [ ] T001 Find the overdue invoices',
  '',
  '3. three',
  '4. four',
  '',
  '| Who | May |',
  '|---|:-:|',
  '| Admin | yes |',
  '| Seller | no |',
  '',
  '```ts',
  'const a = 1',
  '',
  'const b = 2',
  '```',
  '',
  '> a quote',
  '',
  '---',
].join('\n')

describe('splitting a document into rows', () => {
  const blocks = splitMarkdown('spec', DOC)
  it('makes a row of each heading, paragraph, list item, table row and code block', () => {
    expect(blocks.map((block) => [block.kind, block.text])).toEqual([
      ['heading', 'Resend all'],
      ['paragraph', 'One click resends every overdue invoice. It never sends twice.'],
      ['item', 'Admins only'],
      ['item', 'Up to 100'],
      ['item', 'in batches of 20'],
      ['item', 'T001 Find the overdue invoices'],
      ['item', 'three'],
      ['item', 'four'],
      ['head', 'Who | May'],
      ['row', 'Admin | yes'],
      ['row', 'Seller | no'],
      ['code', 'const a = 1 const b = 2'],
      ['quote', 'a quote'],
      ['rule', ''],
    ])
  })
  it('keeps what each row needs to look as before', () => {
    expect(blocks[4]).toMatchObject({ depth: 1, md: '- in batches of 20' })
    expect(blocks[5].md).toBe('- [ ] T001 Find the overdue invoices')
    expect(blocks[6].md).toBe('3. three')
    expect(blocks[0]).toMatchObject({ level: 1 })
    expect(blocks[9]).toMatchObject({ cells: ['Admin', 'yes'], table: 0, align: [null, 'center'] })
    expect(blocks[11].md).toContain('const b = 2')
    expect(blocks[13].commentable).toBe(false)
  })
  it('gives two rows with the same words different keys', () => {
    const twice = splitMarkdown('tasks', '- same\n- other\n- same')
    expect(twice[0].key).not.toBe(twice[2].key)
    expect(twice[0].print).toBe(twice[2].print)
  })
  it('does not let a ticked task change the row', () => {
    expect(splitMarkdown('tasks', '- [x] T001 Find')[0].print).toBe(splitMarkdown('tasks', '- [ ] T001 Find')[0].print)
  })
  it('has no rows for an empty document', () => {
    expect(splitMarkdown('spec', '')).toEqual([])
  })
})

const board = (name: string, title: string): DesignBoard => ({ name, title, summary: 'with the button', file: `${name}.html` }) as DesignBoard
const slice = (id: string, title: string, dependsOn: string[] = []): Slice => ({ id, title, lane: 'go', dependsOn, tasks: 2, summary: '' })

describe('rows that are not markdown', () => {
  it('makes a row of each design board and each slice', () => {
    expect(boardBlocks([board('list', 'The list')]).map((block) => [block.kind, block.text, block.board])).toEqual([['board', 'The list', 'list']])
    expect(sliceBlocks([slice('S1', 'Find them'), slice('S2', 'Send them', ['S1'])]).map((block) => block.text)).toEqual(['S1 Find them', 'S2 Send them · needs S1'])
  })
  it('puts the rows of a part in the order they are read', () => {
    const files = { spec: '# Spec', plan: 'Plan text', tasks: '- [ ] T1', split: 'Split text' }
    const parts = { design: [board('a', 'A')], slices: [slice('S1', 'One')] }
    expect(blocksOfPart('tasks', files, parts).map((block) => block.doc)).toEqual(['plan', 'tasks'])
    expect(blocksOfPart('split', files, parts).map((block) => block.doc)).toEqual(['slices', 'split'])
    expect(blocksOfPart('design', files, parts).map((block) => block.kind)).toEqual(['board'])
  })
})

describe('finding the row of a thread again', () => {
  const before = splitMarkdown('spec', '# Spec\n\nAdmins only.\n\nUp to 100.')
  const anchor: Anchor = anchorOf(before[1])
  it('finds it where it was', () => {
    expect(locate(anchor, before)).toMatchObject({ state: 'current', key: before[1].key })
  })
  it('finds it by its words after rows were added above it', () => {
    const after = splitMarkdown('spec', '# Spec\n\nIntro.\n\nAdmins only.\n\nUp to 100.')
    expect(locate(anchor, after)).toMatchObject({ state: 'current', key: after[2].key })
  })
  it('picks the copy nearest to where it was when the words are there twice', () => {
    const twice = splitMarkdown('tasks', '- same\n- a\n- b\n- same')
    const last = anchorOf(twice[3])
    expect(locate(last, splitMarkdown('tasks', '- x\n- same\n- a\n- b\n- same'))).toMatchObject({ state: 'current', index: 4 })
  })
  it('is outdated once the row changed, and says which row reads most like it now', () => {
    const changed = splitMarkdown('spec', '# Spec\n\nAdmins and owners only.\n\nUp to 100.')
    expect(locate(anchor, changed)).toMatchObject({ state: 'outdated', near: changed[1].key })
  })
  it('is outdated with no row near it when the row is gone', () => {
    expect(locate(anchor, splitMarkdown('spec', '# Spec\n\nSomething else entirely.'))).toEqual({ state: 'outdated', near: null })
  })
  it('only looks in the document it was written on', () => {
    const elsewhere = splitMarkdown('plan', 'Admins only.')
    expect(locate(anchor, elsewhere).state).toBe('outdated')
  })
})

describe('rows that changed since you looked', () => {
  it('are the rows whose words you have not seen', () => {
    const seen = splitMarkdown('spec', '# Spec\n\nAdmins only.').map((block) => block.print)
    const now = splitMarkdown('spec', '# Spec\n\nAdmins and owners.\n\nNew row.')
    expect([...changedRows(now, seen)]).toEqual([now[1].key, now[2].key])
  })
  it('are none when nothing was kept of what you saw', () => {
    expect(changedRows(splitMarkdown('spec', '# Spec'), undefined).size).toBe(0)
  })
})
