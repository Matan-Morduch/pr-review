import { describe, expect, it } from 'vitest'
import { pendingQuestion, toConsoleItems } from './transcript'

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

describe('what the app adds under your words', () => {
  it('is not shown as yours', async () => {
    const { sessionAskPrompt } = await import('../review/prompts')
    const { withHandedTurns } = await import('./btw')
    const sent = withHandedTurns(sessionAskPrompt('Why two handlers?'), [{ id: '1', question: 'q', answer: 'a', status: 'done', at: '', handed: false }])
    expect(toConsoleItems([{ role: 'user', text: sent, at: '' }])).toMatchObject([{ text: 'Why two handlers?', folded: false, label: null }])
  })

  it('leaves out the rule on marking ready that a chat message carries', async () => {
    const { withReadyRule } = await import('./runPolicy')
    expect(toConsoleItems([{ role: 'user', text: withReadyRule('chat', 'flip the pr'), at: '' }])).toMatchObject([{ text: 'flip the pr', folded: false, label: null }])
  })
})
