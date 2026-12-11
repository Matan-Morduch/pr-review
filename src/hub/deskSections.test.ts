import { describe, expect, it } from 'vitest'
import { buildDesk, type DeskCandidate, type DeskItem } from './desk'
import { blockId, deskOrder, deskSections, laterSummary } from './deskSections'

const NOW = new Date('2026-12-08T12:00:00Z')
const candidate = (key: string, extra: Partial<DeskCandidate> = {}): DeskCandidate => ({
  key,
  kind: 'pr',
  project: 'ANCR-1',
  code: key,
  title: key,
  href: `?${key}`,
  state: 'you',
  note: '',
  at: '2026-12-08T10:00:00Z',
  ...extra,
})
const desk = (candidates: DeskCandidate[], marks: Record<string, { touched?: string; snoozed?: string; ignored?: string }> = {}, order: string[] = []) =>
  buildDesk(candidates, { since: '2026-12-01T00:00:00Z', marks }, NOW, order)
const keys = (items: DeskItem[]) => items.map((item) => item.key)

describe('desk sections', () => {
  const items = desk(
    [
      candidate('pr:mine', { project: 'ANCR-1' }),
      candidate('pr:busy', { project: 'ANCR-1', state: 'working' }),
      candidate('pr:other', { project: 'ANCR-2' }),
      candidate('work:prod', { project: '', kind: 'investigation', area: 'production' }),
      candidate('pr:opened', { project: 'ANCR-2', state: 'idle' }),
      candidate('pr:sleepy', { project: 'ANCR-1' }),
    ],
    { 'pr:opened': { touched: '2026-12-08T09:00:00Z' }, 'pr:sleepy': { snoozed: '2026-12-08T15:00:00Z' } },
    ['ANCR-1', 'ANCR-2'],
  )

  it('splits the desk by whose turn it is, production first', () => {
    const sections = deskSections(items, {}, 'all')
    expect(sections.map((section) => [section.id, keys(section.items)])).toEqual([
      ['you', ['work:prod', 'pr:mine', 'pr:other']],
      ['working', ['pr:busy']],
      ['later', ['pr:sleepy', 'pr:opened']],
    ])
  })

  it('hides what Claude is working on when only what needs you is shown', () => {
    expect(deskSections(items, {}, 'you').map((section) => section.id)).toEqual(['you', 'later'])
  })

  it('groups each section by project, in priority order', () => {
    const you = deskSections(items, {}, 'all')[0]
    expect(you.blocks.map((block) => [block.project, keys(block.rows)])).toEqual([
      ['', ['work:prod']],
      ['ANCR-1', ['pr:mine']],
      ['ANCR-2', ['pr:other']],
    ])
  })

  it('marks rows of an escalation or production project, never other ones', () => {
    const you = deskSections(items, { 'ANCR-2': 'escalation' }, 'all')[0]
    expect(you.items.map((item) => [item.key, you.areaOf(item)])).toEqual([
      ['pr:other', 'escalation'],
      ['work:prod', 'production'],
      ['pr:mine', 'other'],
    ])
  })

  it('shows ignored items only under All, after what Claude is working on', () => {
    const ignoredItem = candidate('pr:quiet')
    const withIgnored = desk([candidate('pr:mine'), candidate('pr:busy', { state: 'working' }), ignoredItem], { 'pr:quiet': { ignored: `you||${ignoredItem.at}` } })
    expect(deskSections(withIgnored, {}, 'all').map((section) => [section.id, keys(section.items)])).toEqual([
      ['you', ['pr:mine']],
      ['working', ['pr:busy']],
      ['ignored', ['pr:quiet']],
    ])
    expect(deskSections(withIgnored, {}, 'you').map((section) => section.id)).toEqual(['you'])
  })

  it('leaves out an empty section', () => {
    expect(deskSections(desk([candidate('pr:mine')]), {}, 'all').map((section) => section.id)).toEqual(['you'])
  })

  it('moves the keyboard over what is shown, Later only when it is open', () => {
    const sections = deskSections(items, {}, 'all')
    expect(keys(deskOrder(sections, false))).toEqual(['work:prod', 'pr:mine', 'pr:other', 'pr:busy'])
    expect(keys(deskOrder(sections, true))).toEqual(['work:prod', 'pr:mine', 'pr:other', 'pr:busy', 'pr:sleepy', 'pr:opened'])
    expect(keys(deskOrder(sections, false, new Set([blockId('you', 'ANCR-1')])))).toEqual(['work:prod', 'pr:other', 'pr:busy'])
  })
})

describe('later summary', () => {
  it('counts snoozed items, opened ones and waiting projects', () => {
    const items = desk(
      [candidate('a', { state: 'idle' }), candidate('b'), candidate('c')],
      { a: { touched: '2026-12-08T09:00:00Z' }, b: { snoozed: '2026-12-08T15:00:00Z' }, c: { snoozed: '2026-12-08T15:00:00Z' } },
    )
    expect(laterSummary(items, 2)).toBe('2 snoozed · 1 opened earlier · 2 projects waiting')
  })

  it('says only what there is', () => {
    expect(laterSummary([], 1)).toBe('1 project waiting')
    expect(laterSummary([], 0)).toBe('')
  })
})
