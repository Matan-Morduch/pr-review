import { describe, expect, it } from 'vitest'
import { ACTIONS, levelsOfToday, newLevels } from './autopilot'
import { askLevels, autopilotName, chipLabel, choiceDraft, levelOf, matchesAll, rowsShown, tableOfFollower } from './autopilotLevels'

const on = (levels = newLevels()) => ({ on: true, levels })

describe('the level of a table', () => {
  it('knows the three levels, and calls every other table Custom', () => {
    expect(levelOf({ on: false, levels: levelsOfToday(true) })).toBe('off')
    expect(levelOf(on(askLevels()))).toBe('ask')
    expect(levelOf(on())).toBe('recommended')
    expect(levelOf(on(levelsOfToday(true)))).toBe('custom')
  })
  it('one changed row is Custom, whichever row it is', () => {
    for (const row of ACTIONS) {
      const other = row.levels.find((level) => level !== newLevels()[row.id])
      if (other) expect([row.id, levelOf(on({ ...newLevels(), [row.id]: other }))]).toEqual([row.id, 'custom'])
    }
  })
  it('Ask me first asks before each thing it can ask about, and still looks', () => {
    expect(Object.entries(askLevels()).filter(([, level]) => level === 'self').map(([id]) => id)).toEqual(['scan', 'ticket-fix', 'rollout-retry', 'prepare'])
    expect(askLevels().merge).toBe('never')
  })
  it('says the level in words, and the counts only for Custom', () => {
    expect(autopilotName(on())).toBe('Recommended')
    expect(autopilotName({ on: false, levels: newLevels() })).toBe('Off')
    expect(autopilotName(on({ ...newLevels(), fix: 'self' }))).toBe('Custom, 5 by itself, 7 ask')
  })
  it('a page header says the level, or that everything is paused', () => {
    const custom = on({ ...newLevels(), fix: 'self' })
    expect(chipLabel(custom, false)).toEqual({ text: 'Autopilot · Custom', tip: 'Autopilot: Custom, 5 by itself, 7 ask' })
    expect(chipLabel(on(), true)).toEqual({ text: 'Autopilot · paused', tip: 'Autopilot: paused (Recommended)' })
  })
})

describe('the rows of Custom', () => {
  it('leaves out merging and the two follow-ups, unless a follow-up was changed', () => {
    const ids = rowsShown(newLevels()).map((row) => row.id)
    expect(ids).toHaveLength(12)
    expect(ids).not.toContain('merge')
    expect(ids).not.toContain('ticket-fix')
    expect(rowsShown({ ...newLevels(), 'ticket-fix': 'never' }).map((row) => row.id)).toContain('ticket-fix')
  })
})

describe('choosing a level', () => {
  const custom = { on: true, levels: { ...newLevels(), fix: 'self' as const }, follows: false }
  it('Off only turns the switch, so the table stays', () => expect(choiceDraft('off', custom)).toEqual({ follows: false, on: false }))
  it('a level writes its whole table', () => expect(choiceDraft('ask', custom)).toEqual({ follows: false, on: true, levels: askLevels() }))
  it('Custom brings back the table you had before', () => {
    expect(choiceDraft('custom', { on: true, levels: newLevels(), follows: false, kept: custom.levels })).toEqual({ follows: false, on: true, custom: true, levels: custom.levels })
    expect(choiceDraft('custom', { ...custom, on: false })).toEqual({ follows: false, on: true, custom: true })
  })
  it('the choice for all projects follows nothing', () => expect(choiceDraft('off', { on: true, levels: newLevels() })).toEqual({ on: false }))
})

describe('a project that follows the choice for all projects', () => {
  const all = on({ ...newLevels(), fix: 'self' })
  it('stops following when its own table or switch was changed in any way', () => {
    expect(matchesAll(all, all)).toBe(true)
    expect(matchesAll({ ...all, on: false }, all)).toBe(false)
    expect(matchesAll(on(), all)).toBe(false)
    expect(matchesAll({ ...on(), dropped: { fix: { at: '', why: '' } } }, all)).toBe(true)
  })
  it('keeps a row that went back to Ask me, until you change that row', () => {
    const dropped = { ...on(), dropped: { fix: { at: '', why: '' } } }
    expect(tableOfFollower(dropped, all.levels, { ...all.levels, move: 'self' })).toMatchObject({ fix: 'ask', move: 'self' })
    expect(tableOfFollower(dropped, all.levels, { ...all.levels, fix: 'never' })).toMatchObject({ fix: 'never' })
  })
})
