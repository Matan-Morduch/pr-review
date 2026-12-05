import { describe, expect, it } from 'vitest'
import { readNewWork, readText, saveNewWork, saveText, WORK_DRAFTS } from './localText'

const memory = () => {
  const values = new Map<string, string>()
  return { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => void values.set(key, value), values }
}

describe('text kept across a reload', () => {
  it('keeps a draft per work item and forgets it once empty', () => {
    const storage = memory()
    saveText(storage, WORK_DRAFTS, 'w-1', 'half a question')
    saveText(storage, WORK_DRAFTS, 'w-2', 'other')
    expect(readText(storage, WORK_DRAFTS, 'w-1')).toBe('half a question')
    saveText(storage, WORK_DRAFTS, 'w-1', '')
    expect(readText(storage, WORK_DRAFTS, 'w-1')).toBe('')
    expect(readText(storage, WORK_DRAFTS, 'w-2')).toBe('other')
  })

  it('survives broken stored data', () => {
    const storage = memory()
    storage.setItem(WORK_DRAFTS, 'not json')
    expect(readText(storage, WORK_DRAFTS, 'w-1')).toBe('')
    saveText(storage, WORK_DRAFTS, 'w-1', 'x')
    expect(readText(storage, WORK_DRAFTS, 'w-1')).toBe('x')
  })

  it('keeps the new-work page per kind', () => {
    const storage = memory()
    saveNewWork(storage, 'ticket', { links: ['https://linear.app/x'], notes: 'my notes' })
    expect(readNewWork(storage, 'ticket')).toEqual({ links: ['https://linear.app/x'], notes: 'my notes' })
    expect(readNewWork(storage, 'idea')).toEqual({ links: [], notes: '' })
    saveNewWork(storage, 'ticket', { links: [], notes: '' })
    expect(readNewWork(storage, 'ticket')).toEqual({ links: [], notes: '' })
  })
})
