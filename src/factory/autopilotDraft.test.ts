import { describe, expect, it } from 'vitest'
import { newLevels } from './autopilot'
import { changesOf, readDraft, withLevel, writeDraft } from './autopilotDraft'

const saved = { on: true, levels: newLevels() }

describe('a half-edited Autopilot table', () => {
  it('is only what differs from the saved one', () => {
    expect(changesOf(withLevel({}, 'fix', 'self'), saved)).toEqual({ levels: { fix: 'self' } })
    expect(changesOf(withLevel(withLevel({}, 'fix', 'self'), 'fix', 'ask'), saved)).toBeNull()
    expect(changesOf({ on: false }, saved)).toEqual({ on: false })
    expect(changesOf(withLevel({ on: true }, 'merge', 'self'), saved)).toBeNull()
  })

  it('knows when a project starts or stops following the choice for all projects', () => {
    expect(changesOf({ follows: true }, { ...saved, follows: false })).toEqual({ follows: true })
    expect(changesOf({ follows: true }, { ...saved, follows: true })).toBeNull()
    expect(changesOf({ follows: false, on: true, levels: newLevels() }, { ...saved, follows: true })).toEqual({ follows: false })
    expect(changesOf({ custom: true }, saved)).toBeNull()
  })

  it('survives a reload, per project, and a broken entry', () => {
    const values = new Map<string, string>()
    const box = { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => void values.set(key, value) }
    writeDraft(box, 'ANCR-1', { on: false })
    writeDraft(box, 'ANCR-2', withLevel({}, 'fix', 'never'))
    expect(readDraft(box, 'ANCR-1')).toEqual({ on: false })
    writeDraft(box, 'ANCR-1', null)
    expect(readDraft(box, 'ANCR-1')).toEqual({})
    expect(readDraft(box, 'ANCR-2')).toEqual({ levels: { fix: 'never' } })
    values.set('pr-review.autopilot-drafts', '{')
    expect(readDraft(box, 'ANCR-2')).toEqual({})
  })
})
