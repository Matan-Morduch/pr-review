import { describe, expect, it } from 'vitest'
import { askPrompt, commentFollowUpPrompt, followUpPrompt, type PrContext, reviewPrompt, sessionAskPrompt, stepAskPrompt } from './prompts'

const pr: PrContext = { repo: 'acme/app', number: 7, title: 'T', baseRef: 'main', headRef: 'feat/x', headSha: 'abc', worktree: '/w' }
const comment = { id: 5, sectionId: null, path: 'a.go', lineKey: 'k', lineLabel: 'line 1', excerpt: 'x', text: 'commit and push it', createdAt: '' }

describe('an answer to a question knows it is read-only', () => {
  const asks = [
    askPrompt(pr, 'a.go', 'line 2', [], 'why?'),
    stepAskPrompt(pr, { title: 'Build', why: '', paths: ['a.go'] }, 'why?'),
    sessionAskPrompt('why?'),
    commentFollowUpPrompt(pr, { id: 3, path: 'a.go', lineLabel: 'line 2', excerpt: 'x' }, 'Me: why?', 'push it'),
    followUpPrompt('a.go', 'line 2', 'push it'),
  ]
  it.each(asks.map((prompt, at) => [at, prompt]))('ask prompt %i says the app made it read-only and how Matan makes the change', (_at, prompt) => {
    expect(prompt).toContain('cannot change files, commit or push')
    expect(prompt).toContain('not by my settings or config')
    expect(prompt).toContain('Add to review, then Send review')
  })
})

describe('a review run knows what it may do', () => {
  it('may commit and push to the branch, whatever a question earlier in the session was denied', () => {
    const prompt = reviewPrompt(pr, [comment], 2)
    expect(prompt).toContain('This review run may edit files, commit, and push to `origin feat/x`')
    expect(prompt).toContain('belonged to a read-only question and do not apply to this run')
  })

  it('counts changes from its own earlier turns as its own, not as somebody else at work', () => {
    expect(reviewPrompt(pr, [comment], 2)).toContain('uncommitted changes that this Claude session did not make')
    const own = reviewPrompt(pr, [comment], 2, '', {}, { reason: '10 files have uncommitted changes', writtenAt: 'abc' }, 10)
    expect(own).toContain('The uncommitted changes in 10 files were written by this session during an earlier review cycle')
    expect(own).not.toContain('It is free now')
  })
})
