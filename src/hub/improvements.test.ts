import { describe, expect, it } from 'vitest'
import { combinedPrState, type Improvement, improvementColumn, prNumbersOf, improvementsForOrchestrator, knownForPrompt, mergeFound, parseFound, sections, stageOf } from './improvements'

const NOW = '2026-12-04T10:00:00.000Z'
const LATER = '2026-12-05T10:00:00.000Z'

const found = (change: Record<string, unknown>) => parseFound({ items: [{ id: null, title: 'Filter by reference field', detail: 'Moran asked', link: 'https://slack/1', status: 'todo', update: '', ...change }] })

describe('the kept list of improvement requests', () => {
  it('adds a request it has not seen as new, with the next number', () => {
    const first = mergeFound([], found({}), NOW)
    const second = mergeFound(first, found({ title: 'A new intro video' }), LATER)
    expect(second.map((item) => [item.id, item.news, item.firstSeenAt])).toEqual([
      ['I-1', 'new', NOW],
      ['I-2', 'new', LATER],
    ])
  })

  it('keeps a known request as it is when nothing changed', () => {
    const [seen] = mergeFound([], found({}), NOW).map((item): Improvement => ({ ...item, news: null, research: 'the plan' }))
    const [again] = mergeFound([seen], found({ id: 'I-1' }), LATER)
    expect([again.news, again.updatedAt, again.research]).toEqual([null, NOW, 'the plan'])
  })

  it('marks a known request as updated when its state moved, and says how', () => {
    const [seen] = mergeFound([], found({}), NOW).map((item): Improvement => ({ ...item, news: null }))
    const [built] = mergeFound([seen], found({ id: 'I-1', status: 'built' }), LATER)
    expect([built.status, built.news, built.update, built.updatedAt]).toEqual(['built', 'updated', 'Was "To do", now "Built".', LATER])
    const [noted] = mergeFound([seen], found({ id: 'I-1', update: 'Moran now wants it on both screens.' }), LATER)
    expect([noted.news, noted.update]).toEqual(['updated', 'Moran now wants it on both screens.'])
  })

  it('does not raise a request you are not interested in again', () => {
    const [ignored] = mergeFound([], found({}), NOW).map((item): Improvement => ({ ...item, news: null, ignored: true }))
    expect(mergeFound([ignored], found({ id: 'I-1', status: 'undecided' }), LATER)[0].news).toBeNull()
  })

  it('reads the old answer shape and drops entries it cannot use', () => {
    expect(parseFound({ items: [{ text: 'Old shape', status: 'asked' }, { title: 'No status' }, 'junk'] })).toEqual([{ id: null, title: 'Old shape', detail: '', link: '', status: 'todo', update: '', lastReplyAt: '' }])
    expect(parseFound(null)).toEqual([])
  })

  it('tells Claude what is on the list already', () => {
    const list = mergeFound([], found({}), NOW).map((item): Improvement => ({ ...item, ignored: true }))
    expect(knownForPrompt(list)).toBe('- I-1 [todo, Matan is not interested] Filter by reference field (https://slack/1)')
    expect(knownForPrompt([])).toBe('')
  })

  it('shows what is open first, and puts built, declined and ignored ones aside', () => {
    const all = mergeFound([], [...found({ status: 'built' }), ...found({ title: 'B', status: 'undecided' }), ...found({ title: 'C' }), ...found({ title: 'D' })], NOW).map((item): Improvement => ({ ...item, news: item.title === 'C' ? 'new' : null, ignored: item.title === 'D' }))
    const { active, closed, ignored } = sections(all)
    expect([active.map((item) => item.title), closed.map((item) => item.title), ignored.map((item) => item.title)]).toEqual([['C', 'B'], ['Filter by reference field'], ['D']])
  })
})

describe('waiting for new replies', () => {
  const waiting = (since: string) => mergeFound([], found({ status: 'undecided' }), NOW).map((item): Improvement => ({ ...item, news: null, waitingSince: since }))

  it('stays out of the list while the thread has nothing newer', () => {
    const [still] = mergeFound(waiting(LATER), found({ id: 'I-1', status: 'undecided', lastReplyAt: NOW }), LATER)
    expect([still.waitingSince, still.news]).toEqual([LATER, null])
    expect(sections([still]).waiting.map((item) => item.id)).toEqual(['I-1'])
    expect(sections([still]).active).toEqual([])
  })

  it('comes back, marked updated, once someone wrote in the thread after you set it aside', () => {
    const [back] = mergeFound(waiting(NOW), found({ id: 'I-1', status: 'undecided', lastReplyAt: LATER }), LATER)
    expect([back.waitingSince, back.news, back.update]).toEqual([null, 'updated', 'New replies in the Slack thread.'])
    expect(sections([back]).active.map((item) => item.id)).toEqual(['I-1'])
  })

  it('keeps Claude\'s own sentence about what changed when it gave one', () => {
    const [back] = mergeFound(waiting(NOW), found({ id: 'I-1', status: 'todo', lastReplyAt: LATER, update: 'Moran decided: build it.' }), LATER)
    expect(back.update).toBe('Moran decided: build it.')
  })
})

describe('stageOf', () => {
  const item = { id: 'I-1', research: null, prUrl: null }
  const job = (kind: string, state: 'queued' | 'running' | 'done' | 'failed', subject = 'I-1') => ({ kind, subject, state })

  it('follows the work on a request', () => {
    expect(stageOf(item, [])).toBe('open')
    expect(stageOf(item, [job('research', 'running')])).toBe('researching')
    expect(stageOf(item, [job('research', 'running', 'I-2')])).toBe('open')
    expect(stageOf({ ...item, research: 'doc' }, [job('research', 'done')])).toBe('researched')
    expect(stageOf({ ...item, research: 'doc' }, [job('research', 'done'), job('build', 'queued')])).toBe('building')
    expect(stageOf({ ...item, prUrl: 'https://github.com/a/b/pull/3' }, [job('build', 'done')])).toBe('pr')
    expect(stageOf(item, [job('build', 'failed')])).toBe('failed')
  })
})

describe('what the orchestrator is told about improvement requests', () => {
  const [item] = mergeFound([], found({}), NOW)

  it('is nothing when the list is empty', () => {
    expect(improvementsForOrchestrator([], [])).toBe('')
  })

  it('carries each request with its state, its pull request and its research', () => {
    const text = improvementsForOrchestrator([{ ...item, research: '# What is asked\nA filter', prUrl: 'https://github.com/acme/shop/pull/9' }], [])
    expect(text).toContain('- I-1 [To do; built by a Claude agent, pull request open] Filter by reference field')
    expect(text).toContain('Pull request: https://github.com/acme/shop/pull/9')
    expect(text).toContain('    # What is asked')
  })

  it('says when a build is in progress, and cuts long research', () => {
    const text = improvementsForOrchestrator([{ ...item, research: 'x'.repeat(5000) }], [{ kind: 'build', subject: 'I-1', state: 'running' }])
    expect(text).toContain('a Claude agent is building it now')
    expect(text).toContain('[research cut here')
    expect(text.length).toBeLessThan(2500)
  })

  it('leaves out the research of a request Matan is not interested in', () => {
    const text = improvementsForOrchestrator([{ ...item, ignored: true, research: 'the plan' }], [])
    expect(text).toContain('Matan is not interested')
    expect(text).not.toContain('the plan')
  })
})

describe('improvementColumn', () => {
  const item = { id: 'I-1', research: null, prUrl: null, status: 'todo' as const }
  const pr = 'https://github.com/a/b/pull/5'
  it('moves an improvement along the board', () => {
    expect(improvementColumn(item, [], null, false)).toBe('todo')
    expect(improvementColumn({ ...item, research: 'r' }, [], null, false)).toBe('understanding')
    expect(improvementColumn(item, [{ kind: 'build', subject: 'I-1', state: 'running' }], null, false)).toBe('building')
    expect(improvementColumn({ ...item, prUrl: pr }, [], 'open', false)).toBe('building')
    expect(improvementColumn({ ...item, prUrl: pr }, [], 'merged', false)).toBe('demo')
    expect(improvementColumn({ ...item, prUrl: pr }, [], 'merged', true)).toBe('devtest')
    expect(improvementColumn({ ...item, prUrl: pr }, [{ kind: 'devtest', subject: 'I-1', state: 'done', result: { failed: 1 } }], 'merged', true)).toBe('devtest')
    expect(improvementColumn({ ...item, prUrl: pr }, [{ kind: 'devtest', subject: 'I-1', state: 'done', result: { failed: 0, bugs: [] } }], 'merged', true)).toBe('done')
    expect(improvementColumn({ ...item, status: 'built' }, [], null, false)).toBe('done')
  })
})

describe('the pull requests of an improvement', () => {
  it('finds every pull request the request names, and waits for all of them', () => {
    expect(prNumbersOf({ prUrl: 'https://github.com/a/b/pull/14023', detail: 'Backend merged (PRs #14023 and #14026); the frontend PR #14047 is a draft.', update: '' })).toEqual([14023, 14026, 14047])
    expect(combinedPrState(['merged', 'merged', 'open'])).toBe('open')
    expect(combinedPrState(['merged', null, 'merged'])).toBe('merged')
    expect(combinedPrState(['closed', 'merged'])).toBe('merged')
    expect(combinedPrState([null])).toBeNull()
  })
})
