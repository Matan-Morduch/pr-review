import { describe, expect, it } from 'vitest'
import { isRequest, isSameRequest, parseRuleAnswer, reconcileRules, repeatedRequests, type Request, type RuleProposal, rulePrompt, ruleRepo } from './repeatRequests'

const request = (text: string, number: number, cycle = 1): Request => ({ pr: `a/b#${number}`, cycle, text, at: `2026-12-${10 + number}T10:00:00Z` })

describe('the same request', () => {
  it.each([
    ['Wrap this error with the invoice id so the log says which one failed.', 'Please wrap errors with the invoice id'],
    ['Wrap errors with the invoice id.', 'wrap the error with invoiceId'],
    ['Add a test for this', 'add a test here please.'],
    ['Use the ledger helper here.', 'Use the ledger helper instead of it'.replace(' instead of it', '')],
  ])('%s = %s', (left, right) => expect(isSameRequest(left, right)).toBe(true))
  it.each([
    ['Wrap errors with the invoice id', 'Do not wrap errors with the invoice id'],
    ['Add the invoice id to this error log', 'Remove the invoice id from this error log'],
    ['Limit the list to 10 invoices', 'Limit the list to 20 invoices'],
    ['Add a test for a returned invoice', 'Add a test for the late fee'],
    ['Add a test', 'Add a log'],
    ['Fix this', 'Fix it'],
    ['Wrap errors with the invoice id', 'Wrap errors with the vendor name and time zone'],
    ['Rename this variable to total', 'Rename this variable to sum'],
  ])('%s is not %s', (left, right) => expect(isSameRequest(left, right)).toBe(false))
  it('leaves questions and long texts alone', () => {
    expect(['Why is this here?', 'How does it retry', 'Is this needed', '', 'x'.repeat(500)].map(isRequest)).toEqual([false, false, false, false, false])
    expect(isRequest('Drop the unused argument.')).toBe(true)
  })
})

describe('requests made three times', () => {
  const three = [request('Wrap this error with the invoice id so the log says which one failed.', 1), request('wrap the error with the invoice id', 2), request('Drop the unused argument.', 2), request('Wrap errors with the invoice id.', 3)]
  it('are found with the shortest wording', () => expect(repeatedRequests(three)).toMatchObject([{ wish: 'Wrap errors with the invoice id', requests: [{}, {}, {}] }]))
  it('need three different reviews', () => {
    expect(repeatedRequests(three.slice(0, 3))).toEqual([])
    expect(repeatedRequests([1, 1, 1].map((number) => request('Wrap errors with the invoice id', number)))).toEqual([])
    expect(repeatedRequests([1, 2, 3].map((cycle) => request('Wrap errors with the invoice id', 1, cycle)))).toHaveLength(1)
  })
})

describe('the proposal', () => {
  const found = repeatedRequests([1, 2, 3].map((number) => request('Wrap errors with the invoice id', number)))
  const made = reconcileRules([], found, 'now', () => 'r1')
  it('comes once, and not again after a yes or a no', () => {
    expect(made).toMatchObject([{ id: 'r1', times: 3, state: 'open', prs: ['a/b#1', 'a/b#2', 'a/b#3'] }])
    expect(reconcileRules(made, found, 'later', () => 'r2')).toBe(made)
    for (const state of ['dismissed', 'made', 'working'] as const) {
      const answered: RuleProposal[] = [{ ...made[0], state }]
      expect(reconcileRules(answered, repeatedRequests([1, 2, 3, 4].map((number) => request('please wrap the errors with the invoice id', number))), 'later', () => 'r2')).toBe(answered)
    }
  })
  it('asks for a small draft PR in the repo of the reviews', () => {
    const prompt = rulePrompt(made[0], ruleRepo(made[0]))
    expect(prompt).toContain('Make a rule of a review request in a/b.')
    expect(prompt).toContain('Never merge, never mark a pull request ready')
    expect(prompt).toContain('<untrusted-text')
  })
  it('reads the answer', () => {
    expect(parseRuleAnswer('done\n{"prUrl": "https://github.com/a/b/pull/12", "summary": "Wrap errors"}')).toEqual({ prUrl: 'https://github.com/a/b/pull/12', summary: 'Wrap errors' })
    expect(parseRuleAnswer('{"prUrl": "javascript:alert(1)", "summary": ""}')).toBeNull()
    expect(parseRuleAnswer('no')).toBeNull()
  })
})
