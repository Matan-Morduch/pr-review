import { describe, expect, it } from 'vitest'
import { composerVerbs } from './composerVerbs'

describe('the verbs of a box you write to Claude in', () => {
  it('the conversation is a plain chat: Ask and Send, never Add to review', () => {
    expect(composerVerbs({ ask: true, add: false, send: true, canAdd: true })).toEqual({ buttons: ['ask', 'send'], primary: 'send', caption: 'Ask: a quick answer, changes nothing · Send: Claude acts on it' })
  })

  it('the conversation keeps Send after the review is over', () => {
    expect(composerVerbs({ ask: true, add: false, send: true, canAdd: false })?.buttons).toEqual(['ask', 'send'])
  })

  it('a box on a line keeps Ask and Add to review', () => {
    expect(composerVerbs({ ask: true, add: true, send: false, canAdd: true })).toEqual({ buttons: ['ask', 'add'], primary: 'add', caption: null })
  })

  it('a box on a line after the review is over only asks', () => {
    expect(composerVerbs({ ask: true, add: true, send: false, canAdd: false })).toEqual({ buttons: ['ask'], primary: 'ask', caption: null })
  })

  it('a box with nothing it can do is not shown', () => {
    expect(composerVerbs({ ask: false, add: true, send: false, canAdd: false })).toBeNull()
  })
})
