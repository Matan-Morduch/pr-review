import { describe, expect, it } from 'vitest'
import { splitMenu } from './menuEntries'

const entries = (...ids: string[]) => ids.map((id) => ({ id, label: id }))
const ids = (list: { id: string }[]) => list.map((entry) => entry.id)
const PROJECT = entries('run', 'wait', 'demo-check', 'hold', 'fresh', 'decisions', 'sessions', 'docs', 'history', 'copy', 'rename', 'pin', 'close', 'archive')

describe('the ⋯ menu of an item', () => {
  it('shows seven entries of a project and keeps the rest behind More', () => {
    const { shown, more } = splitMenu('feature', PROJECT)
    expect(ids(shown)).toEqual(['run', 'decisions', 'docs', 'history', 'rename', 'pin', 'close'])
    expect(ids(more)).toEqual(['wait', 'demo-check', 'hold', 'fresh', 'sessions', 'copy', 'archive'])
  })
  it('loses no entry, also one it does not know', () => {
    const all = [...PROJECT, ...entries('something-new')]
    const { shown, more } = splitMenu('feature', all)
    expect(ids([...shown, ...more]).sort()).toEqual(ids(all).sort())
    expect(ids(more)).toContain('something-new')
  })
  it('does the same for a bug, a task or an idea only with more than 8 entries', () => {
    const eight = entries('wait', 'hold', 'sessions', 'docs', 'history', 'copy', 'close', 'archive')
    for (const kind of ['bug', 'task', 'idea'] as const) {
      expect(splitMenu(kind, eight)).toEqual({ shown: eight, more: [] })
      expect(ids(splitMenu(kind, [...eight, ...entries('pin')]).shown)).toEqual(['docs', 'history', 'pin', 'close'])
    }
  })
  it('keeps Fix it now and End the hold on top: nothing else on the page may offer them', () => {
    expect(ids(splitMenu('bug', entries('wait', 'end-hold', 'sessions', 'docs', 'history', 'copy', 'look', 'fix', 'rename', 'pin', 'close', 'archive')).shown)).toEqual(['fix', 'end-hold', 'docs', 'history', 'rename', 'pin', 'close'])
  })
})
