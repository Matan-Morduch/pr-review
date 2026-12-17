import { describe, expect, it, vi } from 'vitest'
import { sendDraft } from './sendDraft'

describe('sendDraft', () => {
  it('clears the draft only once the message was taken', async () => {
    const order: string[] = []
    const clear = vi.fn(() => order.push('clear'))
    const sent = await sendDraft('Why?', async () => {
      order.push('sent')
      return true
    }, clear)
    expect(sent).toBe(true)
    expect(order).toEqual(['sent', 'clear'])
  })

  it('keeps the draft when the message was not taken', async () => {
    const clear = vi.fn()
    expect(await sendDraft('Why?', async () => false, clear)).toBe(false)
    expect(clear).not.toHaveBeenCalled()
  })

  it('keeps the draft when sending threw', async () => {
    const clear = vi.fn()
    expect(await sendDraft('Why?', async () => Promise.reject(new Error('down')), clear)).toBe(false)
    expect(clear).not.toHaveBeenCalled()
  })
})
