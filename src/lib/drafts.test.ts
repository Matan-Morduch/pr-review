import { describe, expect, it } from 'vitest'
import { closeDraft, draftId, draftText, openDraft, takeJustOpened, writeDraft } from './drafts'

describe('drafts of comment and question boxes', () => {
  it('keeps what was typed until the box is closed', () => {
    const id = draftId('line', 'a.go', 'k1', 'comment')
    expect(draftText(id)).toBeNull()
    openDraft(id)
    expect(draftText(id)).toBe('')
    writeDraft(id, 'half a thought')
    openDraft(id)
    expect(draftText(id)).toBe('half a thought')
    closeDraft(id)
    expect(draftText(id)).toBeNull()
  })

  it('focuses a box only right after the user opened it', () => {
    const id = draftId('line', 'a.go', 'k2', 'ask')
    openDraft(id)
    expect(takeJustOpened(id)).toBe(true)
    expect(takeJustOpened(id)).toBe(false)
    closeDraft(id)
  })
})
