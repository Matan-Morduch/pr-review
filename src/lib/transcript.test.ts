import { describe, expect, it } from 'vitest'
import { pendingQuestion } from './transcript'

describe('the question a running chat answers', () => {
  const chat = [
    { role: 'me' as const, text: 'Earlier question', at: '1' },
    { role: 'claude' as const, text: 'Earlier answer', at: '2' },
    { role: 'me' as const, text: 'Why is there a read fallback?', at: '3' },
  ]

  it('shows your last message while Claude answers it and the transcript does not have it yet', () => {
    expect(pendingQuestion('chat', chat, [{ type: 'assistant', text: 'Earlier answer', at: '2' }])).toBe('Why is there a read fallback?')
  })

  it('shows nothing once the transcript holds it, or for runs that are not a chat', () => {
    expect(pendingQuestion('chat', chat, [{ type: 'user', text: 'Why is there a read fallback?', at: '3', label: null, gist: null, folded: false }])).toBeNull()
    expect(pendingQuestion('review', chat, [])).toBeNull()
  })
})
