import { describe, expect, it } from 'vitest'
import { e2eHeadline, e2eProgressOf, e2eSettled, withoutE2eTag } from './e2eProgress'
import type { E2eBugView, E2eFix } from './featureE2e'

const filed = (fix: E2eFix): E2eBugView => ({ state: 'filed', id: 'ANCR-9001', url: 'u', fix })
const PR: E2eFix = { state: 'pr', number: 15800, href: '?pr=x' }
const say = (view: E2eBugView, over: Partial<Omit<Parameters<typeof e2eProgressOf>[0], 'view'>> = {}) => e2eProgressOf({ view, rollouts: [], jobs: [], bugs: [], ...over })
const waiting = { rollouts: [{ number: 15800, state: 'waiting' as const }] }
const verify = (over: object) => ({ kind: 'verify' as const, subject: '#15800', state: 'done' as const, input: {}, result: null, ...over })

describe('a bug of the suite until its fix is checked', () => {
  it.each<[string, E2eBugView, string, string]>([
    ['nothing done', { state: 'open', failure: '' }, 'open', 'product bug'],
    ['only a ticket', filed({ state: 'none' }), 'open', 'product bug'],
    ['a fix that failed', filed({ state: 'failed', why: 'x' }), 'open', 'product bug'],
    ['fixing', filed({ state: 'fixing' }), 'fixing', 'being fixed'],
    ['a fix PR', filed(PR), 'fixing', 'fix is ready'],
    ['a merged fix', filed({ ...PR, state: 'merged' }), 'merged', 'fix merged'],
    ['dropped', { state: 'dropped' }, 'dropped', 'dropped'],
  ])('%s', (_what, view, stage, pill) => expect(say(view)).toMatchObject({ stage, pill }))

  it("a bug's own PR is no PR of the feature: the watch on demo says that it is merged", () => {
    expect(say(filed(PR), waiting)).toMatchObject({ stage: 'merged', line: 'Not on demo yet. It is done once the fix is checked there.' })
    expect(say(filed(PR), { rollouts: [{ number: 1, state: 'waiting' }] }).stage).toBe('fixing')
    expect(say(filed(PR), { rollouts: [{ number: 15800, state: 'on-demo' }] }).line).toMatch(/is on demo, not checked/)
    expect(say(filed(PR), { rollouts: [{ number: 15800, state: 'gave-up' }] })).toMatchObject({ stage: 'merged', tone: 'you' })
  })
  it('follows the check on demo', () => {
    expect(say(filed(PR), { ...waiting, jobs: [verify({ state: 'running' })] }).line).toMatch(/checks the fix on demo now/)
    expect(say(filed(PR), { ...waiting, jobs: [verify({ result: { fixed: true } })] })).toMatchObject({ stage: 'fixed', tone: 'done' })
    expect(say(filed(PR), { ...waiting, jobs: [verify({ result: { fixed: false } })] })).toMatchObject({ stage: 'open', pill: 'still there' })
    expect(say(filed(PR), { ...waiting, jobs: [verify({ state: 'failed' })] })).toMatchObject({ stage: 'merged', tone: 'you' })
    expect(say(filed(PR), { ...waiting, jobs: [verify({ subject: '#1', result: { fixed: true } })] }).stage).toBe('merged')
  })
  it('a ticket closed in Linear is done, whoever fixed it', () => {
    expect(say(filed({ state: 'none' }), { bugs: [{ id: 'ANCR-9001', stateType: 'completed' }] }).stage).toBe('fixed')
    expect(say(filed({ state: 'none' }), { bugs: [{ id: 'ANCR-9001', stateType: 'canceled' }] }).stage).toBe('dropped')
    expect(say(filed({ state: 'none' }), { bugs: [{ id: 'ANCR-9001', stateType: 'started' }] }).stage).toBe('open')
  })
})

describe('the headline', () => {
  const run = { passed: 15, productBugs: 1, flaky: 0 }
  it.each<[Parameters<typeof e2eHeadline>[1], string]>([
    [['open'], '15 passed · 1 product bug'],
    [['fixing'], '15 passed · 1 bug being fixed'],
    [['merged'], '15 passed · 1 fix to check on demo'],
    [['fixed'], '15 passed · 1 bug fixed'],
    [['dropped'], '15 passed'],
  ])('%s', (stages, wanted) => expect(e2eHeadline(run, stages)).toBe(wanted))
  it('counts each kind, and bugs that the answer counts but does not list', () => {
    expect(e2eHeadline({ passed: 14, productBugs: 3, flaky: 1 }, ['open', 'merged'])).toBe('14 passed · 2 product bugs · 1 fix to check on demo · 1 sometimes failed')
    expect(e2eHeadline({ passed: 9, productBugs: 0, flaky: 0 }, [])).toBe('9 passed · no product bug')
  })
})

it('drops the tag every title starts with', () => {
  expect(withoutE2eTag('[E2E] Refund is off')).toBe('Refund is off')
  expect(withoutE2eTag('Refund is off')).toBe('Refund is off')
})

describe('finished tests with nothing open are one line', () => {
  const bug = (view: E2eBugView, over = {}) => ({ view, progress: say(view, over) })
  const run = { productBugs: 0, ciUrl: 'https://github.com/x/actions/runs/1' }
  const settled = (over: Partial<Parameters<typeof e2eSettled>[0]>) => e2eSettled({ run, bugs: [], asks: 0, stopped: false, ...over })

  it('no bug and no question', () => expect(settled({})).toBe(true))
  it('a question keeps it open until you press Stop here', () => {
    expect(settled({ asks: 1 })).toBe(false)
    expect(settled({ asks: 1, stopped: true })).toBe(true)
  })
  it.each<[string, E2eBugView, boolean]>([
    ['not decided', { state: 'open', failure: '' }, false],
    ['a ticket on its way', { state: 'filing', fix: false }, false],
    ['a fix that failed', filed({ state: 'failed', why: 'x' }), false],
    ['a ticket', filed({ state: 'none' }), true],
    ['being fixed', filed({ state: 'fixing' }), true],
    ['dropped', { state: 'dropped' }, true],
  ])('a bug: %s', (_what, view, is) => {
    expect(settled({ bugs: [bug(view)], run: { ...run, productBugs: 1 } })).toBe(is)
    expect(settled({ bugs: [bug(view)], run: { ...run, productBugs: 1 }, stopped: true })).toBe(is)
  })
  it('a fix that did not help, or that nobody could check, keeps it open', () => {
    expect(settled({ bugs: [bug(filed(PR), { ...waiting, jobs: [verify({ result: { fixed: false } })] })] })).toBe(false)
    expect(settled({ bugs: [bug(filed(PR), { rollouts: [{ number: 15800, state: 'gave-up' }] })] })).toBe(false)
  })
  it('bugs that are counted but not listed, or no proof of a CI run, keep it open', () => {
    expect(settled({ run: { ...run, productBugs: 1 } })).toBe(false)
    expect(settled({ run: { ...run, ciUrl: '' } })).toBe(false)
  })
})
