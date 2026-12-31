import { describe, expect, it } from 'vitest'
import { answerMessage, answersOf, answersToSend, askSubject, cleanMarks, draftsOf, type DevtestQuestionMark, questionCardsOf, withMark } from './devtestQuestions'

const mark = (over: Partial<DevtestQuestionMark> = {}): DevtestQuestionMark => ({ project: 'ANCR-1', job: 'j1', question: 'Who gets the email?', state: 'answered', answer: 'The client', at: '2026-12-01T10:00:00.000Z', ...over })
const devtest = { id: 'j1', createdAt: '2026-12-01T09:00:00.000Z' }

describe('cleanMarks', () => {
  it('keeps well formed marks and drops the rest', () => {
    expect(cleanMarks({ marks: [mark(), { ...mark(), state: 'eaten' }, { job: 'j1' }, null] })).toEqual([mark()])
    expect(cleanMarks(null)).toEqual([])
  })

  it('keeps an answer only on an answered mark', () => {
    expect(cleanMarks({ marks: [mark({ state: 'skipped', answer: 'x' })] })).toEqual([{ ...mark({ state: 'skipped' }), answer: undefined }])
  })
})

describe('a question that Claude on the project settled', () => {
  it('keeps its note and its pull request, also when you had answered it', () => {
    const settled = mark({ state: 'settled', answer: undefined, note: 'As designed', pr: 12 })
    expect(cleanMarks({ marks: [settled] })).toEqual([settled])
    expect(questionCardsOf(devtest, ['Who gets the email?'], [mark({ pr: 12 })], [], [])[0]).toEqual({ question: 'Who gets the email?', state: 'answered', answer: 'The client', pr: 12 })
  })
})

describe('withMark', () => {
  it('replaces the mark of the same question of the same run', () => {
    const asked = mark({ state: 'asked', answer: undefined })
    expect(withMark([asked, mark({ job: 'j2' })], mark())).toEqual([mark({ job: 'j2' }), mark()])
  })
})

describe('questionCardsOf', () => {
  it('a question without a mark is open', () => {
    expect(questionCardsOf(devtest, ['Who gets the email?'], [], [], [])).toEqual([{ question: 'Who gets the email?', state: 'open' }])
  })

  it('a mark of this run says how it was closed', () => {
    expect(questionCardsOf(devtest, ['Who gets the email?'], [mark()], [], [])).toEqual([{ question: 'Who gets the email?', state: 'answered', answer: 'The client' }])
    expect(questionCardsOf(devtest, ['Who gets the email?'], [mark({ job: 'j0' })], [], [])[0].state).toBe('open')
  })

  it('all questions posted together before marks existed count as asked', () => {
    const jobs = [{ kind: 'ask', subject: '2 questions', state: 'done', createdAt: '2026-12-01T09:30:00.000Z' }]
    expect(questionCardsOf(devtest, ['A?', 'B?'], [], jobs, []).map((card) => card.state)).toEqual(['asked', 'asked'])
    expect(questionCardsOf(devtest, ['A?'], [], [{ ...jobs[0], state: 'failed' }], [])[0].state).toBe('open')
    expect(questionCardsOf(devtest, ['A?'], [], [{ ...jobs[0], subject: askSubject('A?') }], [])[0].state).toBe('open')
  })

  it('an asked question shows the reply from Slack when it came', () => {
    const replies = [{ question: '1. who gets the email?', reply: { who: 'Pat', text: 'The client only' } }]
    expect(questionCardsOf(devtest, ['Who gets the email?'], [mark({ state: 'asked', answer: undefined })], [], replies)[0]).toEqual({ question: 'Who gets the email?', state: 'asked', reply: { who: 'Pat', text: 'The client only' } })
  })
})

describe('messages to the lead', () => {
  it('an answer names the question, asks the lead to act and to write it down', () => {
    const text = answerMessage('ANCR-1', [{ question: 'Who gets the email?', answer: 'The client' }])
    expect(text).toContain('Question: Who gets the email?')
    expect(text).toContain('My answer: The client')
    expect(text).toContain('feature-notes.md')
  })

  it('several answers go in one message, each question with its answer', () => {
    const text = answerMessage('ANCR-1', [
      { question: 'Who gets the email?', answer: 'The client' },
      { question: 'Is it daily?', answer: 'Weekly' },
    ])
    expect(text).toContain('I answered 2 questions')
    expect(text).toContain('1. Question: Who gets the email?\nMy answer: The client')
    expect(text).toContain('2. Question: Is it daily?\nMy answer: Weekly')
    expect(text.match(/feature-notes\.md/g)).toHaveLength(1)
  })

  it('one asked question gets its own job subject', () => {
    expect(askSubject('x'.repeat(300)).length).toBeLessThanOrEqual(120)
  })
})

describe('answersToSend', () => {
  it('takes the written drafts of open questions, in the list order, trimmed', () => {
    expect(answersToSend({ 'B?': ' Weekly ', 'A?': 'The client', 'C?': '  ' }, ['A?', 'B?', 'C?'])).toEqual([
      { question: 'A?', answer: 'The client' },
      { question: 'B?', answer: 'Weekly' },
    ])
  })

  it('ignores drafts of questions that are not open any more', () => {
    expect(answersToSend({ 'Gone?': 'x' }, ['A?'])).toEqual([])
  })
})

describe('draftsOf', () => {
  it('reads kept drafts and drops anything else', () => {
    expect(draftsOf('{"A?":"yes","B?":3}')).toEqual({ 'A?': 'yes' })
    expect(draftsOf('not json')).toEqual({})
    expect(draftsOf('[1]')).toEqual({})
    expect(draftsOf('')).toEqual({})
  })
})

describe('answersOf', () => {
  it('reads the answers of a request, trimmed and capped', () => {
    expect(answersOf({ answers: [{ question: 'A?', text: ' yes ' }, { question: 'B?', text: 'x'.repeat(3000) }, { question: 'C?', text: ' ' }, { question: 3 }] })).toEqual([
      { question: 'A?', answer: 'yes' },
      { question: 'B?', answer: 'x'.repeat(2000) },
    ])
  })

  it('reads the one answer an older page sends', () => {
    expect(answersOf({ questions: ['A?'], text: 'yes' })).toEqual([{ question: 'A?', answer: 'yes' }])
  })

  it('keeps one answer per question', () => {
    expect(answersOf({ answers: [{ question: 'A?', text: 'one' }, { question: 'A?', text: 'two' }] })).toEqual([{ question: 'A?', answer: 'two' }])
  })
})
