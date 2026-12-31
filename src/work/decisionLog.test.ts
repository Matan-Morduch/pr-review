import { describe, expect, it } from 'vitest'
import type { DevtestQuestionMark } from '../hub/devtestQuestions'
import type { OpenQuestion } from '../hub/openQuestions'
import { decisionLog, decisionLogText } from './decisionLog'
import type { Question, WorkItem } from './work'

const asked = (over: Partial<OpenQuestion>): OpenQuestion => ({ id: 'q:shop-1:shop-2', project: 'SHOP-1', ticket: 'SHOP-2', askedBy: 'lead', text: 'How do late fees round?', options: [], recommended: null, askedAt: '2026-12-01T08:00:00.000Z', lastAskedAt: '2026-12-01T08:00:00.000Z', times: 1, found: 'asked', state: 'answered', answer: 'B, round down', answeredAt: '2026-12-03T08:00:00.000Z', ...over })
const mark = (over: Partial<DevtestQuestionMark>): DevtestQuestionMark => ({ project: 'SHOP-1', job: 'dt', question: 'Is the empty page right?', state: 'answered', answer: 'Yes', at: '2026-12-04T08:00:00.000Z', ...over })
const question = (id: string, text: string): Question => ({ id, question: text, why: '', options: [{ key: 'A', label: 'One page', detail: '' }, { key: 'B', label: 'Two pages', detail: '' }], recommended: 'A', evidence: '', board: null })
const none = { questions: [], answers: [] }
const work = (over: Partial<WorkItem>) => ({ questions: [], answers: [], planDecisions: none, ideaDecisions: none, ...over }) as Pick<WorkItem, 'questions' | 'answers' | 'planDecisions' | 'ideaDecisions'>

describe('what you decided on a feature', () => {
  it('puts the lead, the test on demo, the spec and the plan in one list, newest first', () => {
    const log = decisionLog({
      questions: [asked({})],
      marks: [mark({}), mark({ question: 'Show the date?', state: 'skipped', answer: undefined, at: '2026-12-05T08:00:00.000Z' })],
      work: work({ questions: [question('C1', 'One page or two?')], answers: [{ id: 'C1', choice: 'A', own: null, at: '2026-12-01T08:00:00.000Z', sentAt: null }], planDecisions: { questions: [question('P1', 'Split it?')], answers: [{ id: 'P1', choice: null, own: 'No, one PR', at: '2026-12-02T08:00:00.000Z', sentAt: '2026-12-02T09:00:00.000Z' }] } }),
    })
    expect(log.map(({ from, question: text, answer }) => [from, text, answer])).toEqual([
      ['Test on demo', 'Show the date?', 'Skipped: no answer and no change needed'],
      ['Test on demo', 'Is the empty page right?', 'Yes'],
      ['Claude · SHOP-2', 'How do late fees round?', 'B, round down'],
      ['Plan', 'Split it?', 'No, one PR'],
      ['Spec', 'One page or two?', 'A, One page'],
    ])
  })

  it('leaves out what nobody decided: open, taken back by Claude, only asked in Slack, or an option of a question that is gone', () => {
    expect(
      decisionLog({
        questions: [asked({ state: 'open', answer: undefined, answeredAt: undefined }), asked({ state: 'withdrawn', answer: undefined })],
        marks: [mark({ state: 'asked', answer: undefined })],
        work: work({ answers: [{ id: 'C9', choice: 'A', own: null, at: '2026-12-01T08:00:00.000Z', sentAt: null }] }),
      }),
    ).toEqual([])
  })

  it('has what was settled in the chat with its pull request, also a bug, until that pull request is closed without merging', () => {
    const settled = [mark({ question: 'The memo is empty', state: 'settled', answer: undefined, note: 'Reads the right memo now', pr: 77 }), mark({ question: 'Who gets it?', state: 'settled', answer: undefined })]
    const answers = (prs: Record<number, 'merged' | 'closed'>) => decisionLog({ questions: [], marks: settled, prs, work: null }).map((entry) => entry.answer)
    expect(answers({ 77: 'merged' })).toEqual(['Reads the right memo now · #77', 'Settled in the chat'])
    expect(answers({ 77: 'closed' })).toEqual(['Settled in the chat'])
    expect(decisionLog({ questions: [], marks: [mark({ pr: 78 })], work: null })[0].answer).toBe('Yes · #78')
  })

  it('keeps a question you said is not needed any more', () => {
    expect(decisionLog({ questions: [asked({ state: 'withdrawn', answer: 'Not needed any more (you said so)' })], marks: [], work: null })).toHaveLength(1)
  })
})

describe('the decisions a fresh lead gets', () => {
  it('is empty when nothing was decided', () => {
    expect(decisionLogText([])).toBe('')
  })

  it('names the question and the answer, and says the answers stand', () => {
    const text = decisionLogText(decisionLog({ questions: [asked({})], marks: [], work: null }))
    expect(text).toContain('do not ask them again')
    expect(text).toContain('- 2026-12-03 · Claude · SHOP-2: How do late fees round?\n  B, round down')
  })

  it('stays short: the newest 60, long ones cut, and it says how many are left out', () => {
    const many = Array.from({ length: 70 }, (_, at) => asked({ id: `q:${at}`, text: `Question ${at}`, answer: 'x'.repeat(2000), answeredAt: new Date(Date.parse('2026-12-01T00:00:00.000Z') + at * 60_000).toISOString() }))
    const text = decisionLogText(decisionLog({ questions: many, marks: [], work: null }))
    expect(text).toContain('Question 69')
    expect(text).not.toContain('Question 9\n')
    expect(text).toContain('10 older ones are not listed')
    expect(text.length).toBeLessThan(40_000)
  })
})
