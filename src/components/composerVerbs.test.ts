import { describe, expect, it } from 'vitest'
import { composerVerbs } from './composerVerbs'

describe('the verbs of a box you write to Claude in', () => {
  it('a chat has one button, Send: Claude tells a question from a request', () => {
    expect(composerVerbs({ ask: true, add: false, send: true, canAdd: true, running: false })).toEqual({ buttons: ['send'], primary: 'send' })
  })

  it('a chat where Claude is working also has Btw, a side question that does not stop it', () => {
    expect(composerVerbs({ ask: true, add: false, send: true, canAdd: true, running: true })).toEqual({ buttons: ['btw', 'send'], primary: 'send' })
  })

  it('a chat with nowhere to ask on the side has no Btw, also while Claude works', () => {
    expect(composerVerbs({ ask: false, add: false, send: true, canAdd: true, running: true })?.buttons).toEqual(['send'])
  })

  it('the conversation keeps Send after the review is over', () => {
    expect(composerVerbs({ ask: true, add: false, send: true, canAdd: false, running: false })?.buttons).toEqual(['send'])
  })

  it('a box on a line of the review keeps Ask and Add to review, also while Claude works', () => {
    expect(composerVerbs({ ask: true, add: true, send: false, canAdd: true, running: false })).toEqual({ buttons: ['ask', 'add'], primary: 'add' })
    expect(composerVerbs({ ask: true, add: true, send: false, canAdd: true, running: true })).toEqual({ buttons: ['ask', 'add'], primary: 'add' })
  })

  it('a box on a line after the review is over only asks', () => {
    expect(composerVerbs({ ask: true, add: true, send: false, canAdd: false, running: false })).toEqual({ buttons: ['ask'], primary: 'ask' })
  })

  it('a box with nothing it can do is not shown', () => {
    expect(composerVerbs({ ask: false, add: true, send: false, canAdd: false, running: false })).toBeNull()
  })
})
