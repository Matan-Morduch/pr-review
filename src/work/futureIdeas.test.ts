import { describe, expect, it } from 'vitest'
import { changeIdeas, SEED_IDEAS, shapeIdeas } from './futureIdeas'

const AT = '2026-12-05T10:00:00.000Z'

describe('future ideas', () => {
  it('starts with the seed list, automatic investigation first', () => {
    const ideas = shapeIdeas(null, AT)
    expect(ideas).toHaveLength(SEED_IDEAS.length)
    expect(ideas[0]).toMatchObject({ id: 'auto-investigate', title: 'Investigate new alerts by itself', status: 'next' })
  })

  it('keeps a saved list as it is, dropping broken entries', () => {
    const ideas = shapeIdeas({ ideas: [{ id: 'x', title: 'Mine', status: 'done' }, { id: 'BAD ID', title: 'no' }, null] }, AT)
    expect(ideas).toEqual([{ id: 'x', title: 'Mine', text: '', status: 'done', addedAt: AT }])
  })

  it('adds, edits, moves and removes', () => {
    let ideas = shapeIdeas(null, AT)
    ideas = changeIdeas(ideas, { add: 'Dark mode for slices' }, AT, 'i-1')
    expect(ideas.at(-1)).toMatchObject({ id: 'i-1', title: 'Dark mode for slices', status: 'later' })
    ideas = changeIdeas(ideas, { id: 'i-1', status: 'next', text: 'why' }, AT, 'unused')
    expect(ideas.at(-1)).toMatchObject({ status: 'next', text: 'why' })
    ideas = changeIdeas(ideas, { id: 'i-1', move: 'up' }, AT, 'unused')
    expect(ideas.at(-2)?.id).toBe('i-1')
    ideas = changeIdeas(ideas, { id: 'auto-investigate', move: 'up' }, AT, 'unused')
    expect(ideas[0].id).toBe('auto-investigate')
    ideas = changeIdeas(ideas, { id: 'i-1', remove: true }, AT, 'unused')
    expect(ideas.some((idea) => idea.id === 'i-1')).toBe(false)
    expect(changeIdeas(ideas, { id: 'nope', remove: true }, AT, 'unused')).toBe(ideas)
  })
})
