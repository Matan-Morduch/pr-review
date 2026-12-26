import { describe, expect, it } from 'vitest'
import { readText, saveText, WORK_ANSWERS } from './localText'

const memory = () => {
  const values = new Map<string, string>()
  return { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => void values.set(key, value), values }
}

describe('text kept across a reload', () => {
  it('keeps a draft per work item and forgets it once empty', () => {
    const storage = memory()
    saveText(storage, WORK_ANSWERS, 'w-1', 'half a question')
    saveText(storage, WORK_ANSWERS, 'w-2', 'other')
    expect(readText(storage, WORK_ANSWERS, 'w-1')).toBe('half a question')
    saveText(storage, WORK_ANSWERS, 'w-1', '')
    expect(readText(storage, WORK_ANSWERS, 'w-1')).toBe('')
    expect(readText(storage, WORK_ANSWERS, 'w-2')).toBe('other')
  })

  it('survives broken stored data', () => {
    const storage = memory()
    storage.setItem(WORK_ANSWERS, 'not json')
    expect(readText(storage, WORK_ANSWERS, 'w-1')).toBe('')
    saveText(storage, WORK_ANSWERS, 'w-1', 'x')
    expect(readText(storage, WORK_ANSWERS, 'w-1')).toBe('x')
  })
})
