import { describe, expect, it } from 'vitest'
import { answerText, mergeAsked, openQuestionsOf, type OpenQuestion, parseQuestions, questionId, questionsInChat, withAnswer } from './openQuestions'

const claude = (at: string, text: string) => ({ role: 'claude' as const, text, at })
const me = (at: string, text: string, fromApp?: boolean) => ({ role: 'me' as const, text, at, fromApp })

const HANDOVER = 'after a handover, old invoices go to the new contact (A) or stay with the original one (B).'

describe('parseQuestions', () => {
  it('turns an ask-matan block into a question and readable text', () => {
    const parsed = parseQuestions(['Done with the review.', '<ask-matan ticket="ANCR-8724" recommend="A">After a handover, where do old invoices go?', 'A: to the new contact', 'B: they stay with the original one</ask-matan>'].join('\n'))
    expect(parsed.asks).toEqual([{ ticket: 'ANCR-8724', key: null, text: 'After a handover, where do old invoices go?', options: [{ key: 'A', text: 'to the new contact' }, { key: 'B', text: 'they stay with the original one' }], recommended: 'A' }])
    expect(parsed.text).toContain('Question for you about ANCR-8724')
    expect(parsed.text).toContain('**A**: to the new contact (recommended)')
    expect(parsed.text).not.toContain('<ask-matan')
  })

  it('reads a key, an open question without options, and drops a recommendation that is not an option', () => {
    const parsed = parseQuestions('<ask-matan ticket="ANCR-1" key="Flag Name" recommend="C">Ship it on Friday?</ask-matan>')
    expect(parsed.asks).toEqual([{ ticket: 'ANCR-1', key: 'flag-name', text: 'Ship it on Friday?', options: [], recommended: null }])
  })

  it('reads a settled question and leaves other text alone', () => {
    const parsed = parseQuestions('Nothing to ask.\n<question-settled ticket="ANCR-8724">Matan answered in Linear</question-settled>')
    expect(parsed.settled).toEqual([{ ticket: 'ANCR-8724', key: null }])
    expect(parsed.text).toContain('no longer needs your answer')
    expect(parseQuestions('plain answer').text).toBe('plain answer')
  })
})

const asked = (over: Partial<OpenQuestion> = {}): OpenQuestion => ({
  id: questionId('ANCR-8723', 'ANCR-8724', null),
  project: 'ANCR-8723',
  ticket: 'ANCR-8724',
  askedBy: 'lead',
  text: 'Where do old invoices go?',
  options: [
    { key: 'A', text: 'to the new contact' },
    { key: 'B', text: 'stay with the original one' },
  ],
  recommended: 'A',
  askedAt: '2026-12-09T14:53:00Z',
  lastAskedAt: '2026-12-09T14:53:00Z',
  times: 1,
  found: 'asked',
  state: 'open',
  ...over,
})

describe('mergeAsked', () => {
  const ask = { ticket: 'ANCR-8724', key: null, text: 'Where do old invoices go?', options: asked().options, recommended: 'A' }

  it('adds a new open question', () => {
    expect(mergeAsked([], { project: 'ANCR-8723', askedBy: 'lead', at: '2026-12-09T14:53:00Z', asks: [ask], settled: [] })).toEqual([asked()])
  })

  it('asking the same again updates the one open question instead of adding another', () => {
    const merged = mergeAsked([asked()], { project: 'ANCR-8723', askedBy: 'lead', at: '2026-12-09T15:41:00Z', asks: [{ ...ask, text: 'Still: where do old invoices go?' }], settled: [] })
    expect(merged).toHaveLength(1)
    expect(merged[0]).toMatchObject({ text: 'Still: where do old invoices go?', askedAt: '2026-12-09T14:53:00Z', lastAskedAt: '2026-12-09T15:41:00Z', times: 2, state: 'open' })
  })

  it('a question asked again after it was answered opens again', () => {
    const merged = mergeAsked([withAnswer(asked(), 'A', '2026-12-10T08:00:00Z')], { project: 'ANCR-8723', askedBy: 'lead', at: '2026-12-11T08:00:00Z', asks: [ask], settled: [] })
    expect(merged[0]).toMatchObject({ state: 'open', times: 2 })
    expect(merged[0].answer).toBeUndefined()
  })

  it('a settled question is withdrawn, also one only found in the chat', () => {
    const settled = { ticket: 'ANCR-8724', key: null }
    expect(mergeAsked([asked()], { project: 'ANCR-8723', askedBy: 'lead', at: '2026-12-12T08:00:00Z', asks: [], settled: [settled] })[0]).toMatchObject({ state: 'withdrawn', answeredAt: '2026-12-12T08:00:00Z' })
    expect(mergeAsked([], { project: 'ANCR-8723', askedBy: 'lead', at: '2026-12-12T08:00:00Z', asks: [], settled: [settled], found: [asked({ found: 'chat' })] })[0]).toMatchObject({ state: 'withdrawn', found: 'chat' })
  })
})

describe('questionsInChat', () => {
  const recommend = claude('2026-12-09T14:53:12Z', '## ANCR-8724 as a picture\n\nSo the only question for you: **should old invoices go to Bob (A) or stay with Alice (B)?** I recommend A.')
  const first = claude('2026-12-09T15:28:11Z', `**What's not done:**\n- **ANCR-8724 still waits on your A or B** from my diagram: old invoices go to the new contact (A) or stay with the original one (B).`)
  const last = claude('2026-12-09T15:41:55Z', `What's left:\n4. **ANCR-8724 still needs your A or B:** ${HANDOVER}`)

  it('finds the A or B the lead keeps asking for, with its options and recommendation', () => {
    const found = questionsInChat('ANCR-8723', [recommend, first, last, me('2026-12-15T09:08:08Z', 'wait wait what are those 2 prs'), claude('2026-12-15T09:08:46Z', 'Those two PRs fix 8726.')], 'orchestrator')
    expect(found).toEqual([
      {
        id: questionId('ANCR-8723', 'ANCR-8724', null),
        project: 'ANCR-8723',
        ticket: 'ANCR-8724',
        askedBy: 'orchestrator',
        text: 'After a handover, old invoices go to the new contact (A) or stay with the original one (B)?',
        options: [
          { key: 'A', text: 'old invoices go to the new contact' },
          { key: 'B', text: 'stay with the original one' },
        ],
        recommended: 'A',
        askedAt: '2026-12-09T14:53:12Z',
        lastAskedAt: '2026-12-09T15:41:55Z',
        times: 2,
        found: 'chat',
        state: 'open',
      },
    ])
  })

  it('a later message of yours that names the ticket or picks a letter answers it', () => {
    expect(questionsInChat('ANCR-8723', [last, me('2026-12-10T08:00:00Z', 'for 8724 go with A')], 'lead')).toEqual([])
    expect(questionsInChat('ANCR-8723', [last, me('2026-12-10T08:00:00Z', 'B')], 'lead')).toEqual([])
    expect(questionsInChat('ANCR-8723', [last, me('2026-12-10T08:00:00Z', 'Option B please')], 'lead')).toEqual([])
  })

  it('a message the app carried does not answer it, and the lead asking again after your answer keeps it open', () => {
    expect(questionsInChat('ANCR-8723', [last, me('2026-12-10T08:00:00Z', 'Answer from the session of #14167: ANCR-8724 is merged', true)], 'lead')).toHaveLength(1)
    expect(questionsInChat('ANCR-8723', [first, me('2026-12-09T15:30:00Z', 'about 8724 later'), last], 'lead')).toHaveLength(1)
  })

  it('stays quiet without two lettered options or without the asking words', () => {
    expect(questionsInChat('ANCR-8723', [claude('2026-12-09T15:41:55Z', 'ANCR-8724 still needs your A or B: decide where invoices go.')], 'lead')).toEqual([])
    expect(questionsInChat('ANCR-8723', [claude('2026-12-09T15:41:55Z', `ANCR-8724 is done: ${HANDOVER}`)], 'lead')).toEqual([])
    expect(questionsInChat('ANCR-8723', [{ ...last, failed: true }], 'lead')).toEqual([])
  })
})

describe('openQuestionsOf', () => {
  it('what was stored wins over what the chat shows for the same question', () => {
    const stored = withAnswer(asked({ found: 'chat' }), 'A', '2026-12-16T08:00:00Z')
    expect(openQuestionsOf([stored], [asked({ found: 'chat' })])).toEqual([stored])
    expect(openQuestionsOf([], [asked({ found: 'chat' })])).toEqual([asked({ found: 'chat' })])
  })
})

describe('answerText', () => {
  it('names the ticket, the question and the chosen option', () => {
    expect(answerText(asked(), 'A', '')).toBe('My answer to your question about ANCR-8724 ("Where do old invoices go?"): A, to the new contact.')
    expect(answerText(asked(), null, 'Ask product first')).toBe('My answer to your question about ANCR-8724 ("Where do old invoices go?"): Ask product first')
    expect(answerText(asked(), 'B', 'and note it on the ticket')).toBe('My answer to your question about ANCR-8724 ("Where do old invoices go?"): B, stay with the original one. and note it on the ticket')
  })

  it('withAnswer marks it answered with the words you chose', () => {
    expect(withAnswer(asked(), 'A', '2026-12-16T08:00:00Z')).toMatchObject({ state: 'answered', answer: 'A, to the new contact', answeredAt: '2026-12-16T08:00:00Z' })
  })
})
