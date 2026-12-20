import { describe, expect, it } from 'vitest'
import { askCounts, askOf, askTitle, conversationAnswer, latestAskIn, NO_CHANGE_ANSWER } from './discussedAsk'
import { buildThreads, repliesToRead } from './threads'
import { emptyReview, type ReviewState } from './types'

const at = (minute: number) => `2026-12-17T18:${String(minute).padStart(2, '0')}:00.000Z`

const stateWith = (chat: { role: 'me' | 'claude'; text: string }[], pending = false): ReviewState => ({
  ...emptyReview(),
  cycles: [
    {
      number: 1,
      headSha: 'a',
      startedAt: at(0),
      sections: null,
      lineKeys: {},
      comments: [{ id: 8, sectionId: 's1', path: 'acceptance/backend-developer.go', lineKey: 'k', lineLabel: 'line 111', excerpt: 'd.repos.SaveCustomer(…)', text: 'do not use repositories directly only drivers methods', createdAt: at(1) }],
      sentAt: at(2),
      finishedAt: at(3),
      summary: '',
      replies: [{ id: 8, status: 'question', text: 'No driver can do this. Should the acceptance test drop the second vendor?' }],
    },
    ...(pending
      ? [{ number: 2, headSha: 'a', startedAt: at(30), sections: null, lineKeys: {}, comments: [{ id: 9, sectionId: 's1', path: 'acceptance/backend-developer.go', lineKey: 'k', lineLabel: 'line 111', excerpt: '', text: 'Drop it.', createdAt: at(31), replyTo: 8 }], sentAt: null, finishedAt: null, summary: '', replies: [] }]
      : []),
  ],
  commentChats: { '8': chat.map((message, position) => ({ ...message, at: at(10 + position) })) },
})

const rowOf = (state: ReviewState) => repliesToRead(buildThreads(state), 1).asks[0]

describe('a question Claude asked on a comment', () => {
  it('is untouched while nobody talked about it', () => {
    expect(askOf(rowOf(stateWith([])))).toEqual({ discussed: 0, latest: null, ended: null })
  })

  it('counts the conversation after it and keeps where it ended', () => {
    const view = askOf(
      rowOf(
        stateWith([
          { role: 'me', text: 'we no longer have a client with two vendors, check production' },
          { role: 'claude', text: 'Right: production has no real client with two vendors. The 11 rows are leftovers.\n\n- **Two groups.** …' },
        ]),
      ),
    )
    expect(view).toEqual({ discussed: 2, latest: null, ended: 'Right: production has no real client with two vendors.' })
  })

  it('shows the newest thing Claude asks instead of the old question', () => {
    const view = askOf(
      rowOf(
        stateWith([
          { role: 'me', text: 'we are good now we handled it right?' },
          {
            role: 'claude',
            text: [
              'Yes, the data and the code are handled. Comment 8 itself is still open.',
              '',
              '- **Production now:** the 9 records are gone.',
              "- **What's still open on comment 8:** the acceptance test still seeds through `d.repos`. The remaining choice is to keep that repos seeding as an exception or drop the second vendor from the acceptance test.",
            ].join('\n'),
          },
        ]),
      ),
    )
    expect(view.discussed).toBe(2)
    expect(view.latest).toBe("What's still open on comment 8: the acceptance test still seeds through `d.repos`. The remaining choice is to keep that repos seeding as an exception or drop the second vendor from the acceptance test.")
  })

  it('has no newest question while your last message waits for Claude', () => {
    const view = askOf(rowOf(stateWith([{ role: 'claude', text: 'Which one do you want?' }, { role: 'me', text: 'let me think' }])))
    expect(view).toMatchObject({ discussed: 2, latest: null })
  })
})

describe('where a message of Claude asks something', () => {
  it.each([
    ['A question mark', 'I checked it.\n\nShould I rename it too?', 'Should I rename it too?'],
    ['a choice in words', 'Done reading.\n\nThe remaining choice is to keep it or drop it.', 'The remaining choice is to keep it or drop it.'],
    ['a block for the orchestrator is not part of it', 'All handled.\n\n<send-to-orchestrator>\nDecisions needed: should we?\n</send-to-orchestrator>', null],
    ['a statement', 'Renamed both and ran the tests.', null],
    ['a question mark inside code', 'It reads `a?.b` now.', null],
  ])('%s', (_, text, expected) => {
    expect(latestAskIn(text)).toBe(expected)
  })
})

describe('counting open questions', () => {
  it('tells discussed questions from untouched ones and skips answered ones', () => {
    const rows = [rowOf(stateWith([])), rowOf(stateWith([{ role: 'me', text: 'why?' }, { role: 'claude', text: 'Because.' }])), rowOf(stateWith([{ role: 'me', text: 'why?' }], true))]
    expect(askCounts(rows)).toEqual({ open: 2, discussed: 1 })
  })
})

describe('the answers one click writes', () => {
  it('points the review session at the conversation and where it ended', () => {
    const text = conversationAnswer({ discussed: 6, latest: null, ended: 'Production has no real client with two vendors.' })
    expect(text).toContain('our conversation on this comment')
    expect(text).toContain('It ended with: Production has no real client with two vendors. Act on where it ended;')
  })

  it('says to leave the code as it is', () => {
    expect(NO_CHANGE_ANSWER).toMatch(/leave the code as it is/i)
  })
})

describe('the title of the card', () => {
  it.each([
    [1, 0, 'Claude needs 1 answer from you'],
    [1, 1, '1 question discussed, not answered yet'],
    [3, 1, '2 questions to answer · 1 discussed, not answered yet'],
  ])('%i open, %i discussed', (open, discussed, title) => {
    expect(askTitle(open, discussed)).toBe(title)
  })
})
