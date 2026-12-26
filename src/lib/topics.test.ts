import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createTopics } from '../../server/topics.ts'
import { snoozesEnded } from '../hub/snooze.ts'
import { DESK_TOPICS, type StreamMessage, topicsOfFile, topicsOfPath } from './topics.ts'

const START = Date.parse('2026-12-13T10:00:00Z')

describe('what a data file is about', () => {
  it('names the topics of every store', () => {
    expect(topicsOfFile('jobs.json')).toEqual(['jobs'])
    expect(topicsOfFile('merge-queue.json')).toEqual(['merge-queue'])
    expect(topicsOfFile('projects.json')).toEqual(['hub'])
    expect(topicsOfFile('run-queue.json')).toEqual(['runs'])
    expect(topicsOfFile('events.jsonl')).toEqual(['events'])
    expect(topicsOfFile('runs/0a1b.json')).toEqual(['runs'])
    expect(topicsOfFile('work/w-aaaa00005737.json')).toEqual(['work', 'work:w-aaaa00005737'])
  })

  it('gives a PR one topic for its review, viewed lines and explanation', () => {
    expect(topicsOfFile('anchor-g__Mono__14737.review.json')).toContain('reviews')
    for (const file of ['anchor-g__Mono__14737.review.json', 'anchor-g__Mono__14737.json', 'explain/anchor-g__Mono__14737.json', 'evidence/anchor-g__Mono__14737.json']) expect(topicsOfFile(file)).toContain('pr:anchor-g/mono#14737')
  })

  it('covers a store added later, and stays quiet about caches', () => {
    expect(topicsOfFile('proposals.json')).toEqual(['proposals'])
    for (const file of ['typeindex/ab.json', 'local-state.json', 'media/x.json', 'work/w-a1/files/w-b2.json', 'desk.json.tmp', '../outside.json']) expect(topicsOfFile(file)).toEqual([])
  })
})

it('an address names its topics, with or without a query', () => {
  expect(topicsOfPath('/inbox')).toEqual(DESK_TOPICS)
  expect(topicsOfPath('/jobs?ticket=ANCR-1')).toEqual(['jobs', 'runs'])
  expect(topicsOfPath('/work/item?id=w-a1')).toEqual(['work:w-a1', 'runs'])
  expect(topicsOfPath('/something-new')).toEqual([])
})

describe('topic versions', () => {
  beforeEach(() => void vi.useFakeTimers({ now: START }))
  afterEach(() => void vi.useRealTimers())

  const heard = () => {
    const topics = createTopics()
    const messages: StreamMessage[] = []
    const stop = topics.listen((message) => messages.push(message))
    return { topics, messages, stop }
  }

  it('sends the versions on connect', () => {
    const topics = createTopics()
    vi.advanceTimersByTime(1000)
    topics.bump('jobs')
    const messages: StreamMessage[] = []
    topics.listen((message) => messages.push(message))
    expect(messages).toEqual([{ type: 'hello', now: START + 1000, base: START, versions: { jobs: START + 1000 } }])
  })

  it('sends changes of 200 ms together, each topic once with its last version', () => {
    const { topics, messages } = heard()
    topics.bump('jobs')
    topics.bump('jobs', 'desk')
    vi.advanceTimersByTime(199)
    expect(messages).toHaveLength(1)
    vi.advanceTimersByTime(1)
    expect(messages.slice(1)).toEqual([{ type: 'changed', versions: { jobs: START + 2, desk: START + 1 } }])
    vi.advanceTimersByTime(10_000)
    expect(messages).toHaveLength(2)
  })

  it('holds back the chatter of working agents without holding back the rest', () => {
    const { topics, messages } = heard()
    for (let step = 0; step < 49; step += 1) {
      topics.bump('activity')
      vi.advanceTimersByTime(100)
    }
    topics.bump('runs')
    vi.advanceTimersByTime(200)
    expect(messages.slice(1).map((message) => 'versions' in message && Object.keys(message.versions))).toEqual([['activity'], ['runs']])
  })

  it('always grows, also over a restart', () => {
    const first = createTopics()
    first.bump('jobs', 'jobs')
    vi.advanceTimersByTime(5000)
    const second = createTopics()
    let base = 0
    second.listen((message) => message.type === 'hello' && (base = message.base))
    expect(base).toBeGreaterThan(START + 2)
  })

  it('does not count the same content written again', () => {
    const { topics, messages } = heard()
    topics.wrote('jobs.json', '{"a":1}')
    vi.advanceTimersByTime(300)
    topics.wrote('jobs.json', '{"a":1}')
    vi.advanceTimersByTime(300)
    expect(messages).toHaveLength(2)
    topics.wrote('jobs.json', '{"a":2}')
    vi.advanceTimersByTime(300)
    expect(messages).toHaveLength(3)
  })

  it('keeps nothing waiting when nobody listens', () => {
    const { topics, messages, stop } = heard()
    topics.bump('jobs')
    stop()
    topics.bump('desk')
    expect(vi.getTimerCount()).toBe(0)
    expect(messages).toHaveLength(1)
    expect(topics.connections()).toBe(0)
  })
})

it('a snooze that ended in between counts once', () => {
  const marks = { a: { snoozed: new Date(START).toISOString() }, b: {} }
  expect(snoozesEnded(marks, START - 1, START)).toBe(true)
  expect(snoozesEnded(marks, START, START + 1000)).toBe(false)
})

describe('stampOf', () => {
  it('changes with the topics it is asked about, even twice in the same moment, and with no others', async () => {
    const { createTopics } = await import('../../server/topics.ts')
    const topics = createTopics(() => 1000)
    const seen = [topics.stampOf(['jobs', 'hub'])]
    topics.bump('activity')
    expect(topics.stampOf(['jobs', 'hub'])).toBe(seen[0])
    topics.bump('jobs')
    seen.push(topics.stampOf(['jobs', 'hub']))
    topics.bump('hub')
    seen.push(topics.stampOf(['jobs', 'hub']))
    topics.bump('hub')
    seen.push(topics.stampOf(['jobs', 'hub']))
    expect(new Set(seen).size).toBe(4)
  })
})
