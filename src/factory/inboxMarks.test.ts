import { describe, expect, it } from 'vitest'
import { type DeskCandidate, sigOf } from '../hub/desk'
import { createSource } from '../../server/inboxSources'
import { carryDeskMarks, InboxMarkError, type MarkRequest, readMarks, splitRows, withMark } from './inboxMarks'
import { type InboxFacts, inboxRows, NO_MARKS, noFacts } from './inbox'
import { reviewFact } from './reviewFact'
import { reviewRequests, type SearchedPr, teamWords } from './teamWords'

const NOW = new Date('2026-12-13T12:00:00Z')
const rowFor = (number: number, text: string, state: 'comment' | 'stopped' = 'comment') => {
  const facts: InboxFacts = { ...noFacts(NOW.toISOString()), ...(state === 'comment' ? { comments: [{ repo: 'a/b', number, by: 'dana', text, at: `2026-12-13T1${text.length % 2}:00:00Z` }] } : { queue: [{ owner: 'a', repo: 'b', number, title: 't', state: 'stopped' as const, note: text, needsYou: true, queuedAt: '2026-12-13T10:00:00Z', checkedAt: null }] }) }
  return inboxRows(facts)[0]
}
const row = rowFor(1, 'hi')
const newer = rowFor(1, 'again')
const at = NOW.getTime()
const split = (request: Omit<MarkRequest, 'key'>, shown = row, later = at) => splitRows([shown], withMark(NO_MARKS, row, { key: row.key, ...request }, NOW), later)

describe('marks', () => {
  it('clear hides a row until what it says changes', () => {
    expect(split({ action: 'clear' })).toEqual({ shown: [], snoozed: [], muted: [] })
    expect(split({ action: 'clear' }, newer).shown).toEqual([newer])
  })

  it('clears what you saw, so a row that changed meanwhile stays', () => expect(split({ action: 'clear', signature: 'older' }).shown).toEqual([row]))

  it('snooze until a time, a change or new replies', () => {
    const until = '2026-12-13T13:00:00.000Z'
    expect(split({ action: 'snooze', until }, newer).snoozed).toEqual([{ ...newer, until, untilWhat: 'time' }])
    expect(split({ action: 'snooze', until }, row, at + 3_700_000).shown).toEqual([row])
    expect(split({ action: 'snooze', untilWhat: 'change' }).snoozed[0].untilWhat).toBe('change')
    expect(split({ action: 'snooze', untilWhat: 'change' }, newer).shown).toEqual([newer])
    expect(split({ action: 'snooze', untilWhat: 'replies' }, { ...row, signature: 'other' }).snoozed).toHaveLength(1)
    expect(split({ action: 'snooze', untilWhat: 'replies' }, newer).shown).toEqual([newer])
    expect(() => split({ action: 'snooze' })).toThrow(InboxMarkError)
  })

  it('mute covers the subject whatever it says next, and can be taken back', () => {
    const muted = withMark(NO_MARKS, row, { key: row.key, action: 'mute' }, NOW)
    expect(splitRows([newer], muted, at).muted).toEqual([newer])
    expect(splitRows([newer], withMark(muted, newer, { key: newer.key, action: 'unmute' }, NOW), at).shown).toEqual([newer])
  })

  it('a stopped merge cannot be muted, only snoozed', () => {
    const stopped = rowFor(1, 'conflicts', 'stopped')
    expect(() => withMark(NO_MARKS, stopped, { key: stopped.key, action: 'mute' }, NOW)).toThrow('cannot be muted')
    expect(splitRows([stopped], withMark(NO_MARKS, stopped, { key: stopped.key, action: 'clear' }, NOW), at).snoozed).toHaveLength(1)
    expect(splitRows([stopped], withMark(NO_MARKS, row, { key: row.key, action: 'mute' }, NOW), at).shown).toEqual([stopped])
    expect(splitRows([stopped], withMark(NO_MARKS, stopped, { key: stopped.key, action: 'snooze', untilWhat: 'change' }, NOW), at).snoozed).toHaveLength(1)
  })

  it('reads whatever is on disk', () => {
    expect(readMarks(null)).toEqual(NO_MARKS)
    expect(readMarks({ marks: { a: { at: 'x', cleared: 's' }, b: 3 }, muted: [], deskCarried: true })).toEqual({ marks: { a: { at: 'x', cleared: 's' } }, muted: {}, deskCarried: true })
  })
})

describe('marks made on the Desk', () => {
  const candidate: DeskCandidate = { key: 'pr:a/b#1', kind: 'pr', project: 'ANCR-1', code: '#1', title: 't', href: '', state: 'you', note: 'Claude asks you', at: '' }
  const shown = { ...row, deskKey: candidate.key }
  const carried = (mark: object) => carryDeskMarks(NO_MARKS, [shown], [candidate], { since: '', marks: { [candidate.key]: mark } }, NOW)

  it('done becomes cleared, ignored becomes until it changes, a snooze keeps its time', () => {
    expect(splitRows([shown], carried({ done: sigOf(candidate) }), at)).toEqual({ shown: [], snoozed: [], muted: [] })
    expect(splitRows([shown], carried({ ignored: sigOf(candidate) }), at).snoozed[0].untilWhat).toBe('change')
    expect(splitRows([shown], carried({ snoozed: '2026-12-13T13:00:00Z' }), at).snoozed[0].until).toBe('2026-12-13T13:00:00Z')
  })

  it('does not hide the next question on the same PR, and ignores marks about something older', () => {
    expect(splitRows([{ ...shown, signature: 'the next question' }], carried({ done: sigOf(candidate) }), at).shown).toHaveLength(1)
    expect(carried({ done: 'you|ready for review|' })).toEqual({ ...NO_MARKS, deskCarried: true })
  })
})

describe('what Claude did with a review', () => {
  const comment = (id: number) => ({ id, sectionId: null, path: null, lineKey: null, lineLabel: '', excerpt: '', text: `c${id}`, createdAt: '2026-12-13T08:00:00Z' })
  const cycle = { number: 1, headSha: 's', startedAt: '', sections: null, lineKeys: {}, comments: [comment(1), comment(2), comment(3)], sentAt: '2026-12-13T09:00:00Z', finishedAt: '2026-12-13T10:00:00Z', summary: null, replies: [{ id: 1, status: 'done' as const, text: '' }, { id: 2, status: 'not-done' as const, text: '' }, { id: 3, status: 'question' as const, text: 'Keep it?' }] }

  it('counts the replies and names the open questions', () => expect(reviewFact({ cycles: [cycle] })).toMatchObject({ done: 1, leftAsIs: 1, questions: ['Keep it?'], approved: false }))

  it('a question you already answered in the next review is not open', () => {
    const next = { ...cycle, number: 2, comments: [{ ...comment(4), replyTo: 3 }], sentAt: null, finishedAt: null, replies: [] }
    expect(reviewFact({ cycles: [cycle, next] })).toMatchObject({ questions: [], unread: false, sentAt: null })
  })
})

describe('what teammates said', () => {
  const author = (login: string, __typename = 'User') => ({ login, __typename })
  const pr = (extra: Partial<SearchedPr>): SearchedPr => ({ number: 1, title: 't', url: '', isDraft: false, createdAt: '2026-12-10T00:00:00Z', updatedAt: '', baseRefName: '', headRefName: '', headRefOid: '', additions: 10, deletions: 2, author: author('me'), repository: { nameWithOwner: 'a/b' }, ...extra })
  const said = (extra: Partial<SearchedPr>) => teamWords([pr(extra)], 'me', at)
  const review = (login: string, state: string, hour: string, body = '') => ({ state, body, submittedAt: `2026-12-13T${hour}:00:00Z`, author: author(login) })

  it('a request for changes stands until the same person takes it back', () => {
    expect(said({ reviews: { nodes: [review('dana', 'CHANGES_REQUESTED', '08', 'Keep it'), review('dana', 'COMMENTED', '09')] } }).changesRequested).toEqual([{ repo: 'a/b', number: 1, by: 'dana', text: 'Keep it', at: '2026-12-13T08:00:00Z' }])
    expect(said({ reviews: { nodes: [review('dana', 'CHANGES_REQUESTED', '08'), review('dana', 'APPROVED', '09')] } }).changesRequested).toEqual([])
    expect(said({ reviews: { nodes: [review('dana', 'CHANGES_REQUESTED', '08'), review('omer', 'APPROVED', '09')] } }).changesRequested).toHaveLength(1)
  })

  it('a comment is new until you answered it; bots and old ones never are', () => {
    const comment = (login: string, time: string, kind = 'User') => ({ body: `by ${login}`, createdAt: time, author: author(login, kind) })
    expect(said({ comments: { nodes: [comment('dana', '2026-12-13T08:00:00Z')] } }).comments).toMatchObject([{ by: 'dana', text: 'by dana' }])
    expect(said({ comments: { nodes: [comment('dana', '2026-12-13T08:00:00Z'), comment('me', '2026-12-13T09:00:00Z')] } }).comments).toEqual([])
    expect(said({ comments: { nodes: [comment('linear', '2026-12-13T08:00:00Z', 'Bot')] } }).comments).toEqual([])
    expect(said({ comments: { nodes: [comment('dana', '2026-11-01T08:00:00Z')] } }).comments).toEqual([])
  })

  it('names who asks for your review', () => expect(reviewRequests([pr({ author: author('dana') })])).toEqual([{ repo: 'a/b', number: 1, title: 't', author: 'dana', at: '2026-12-10T00:00:00Z', lines: 12 }]))
})

describe('a slow source', () => {
  it('keeps its last answer when a refresh fails, and says since when', async () => {
    let clock = 0
    let answer: () => Promise<number> = async () => 1
    const source = createSource({ name: 'x', everyMs: 10, load: () => answer() }, () => clock)
    expect(await source.read()).toEqual({ value: 1, error: null, since: null, loading: false })
    answer = async () => Promise.reject(new Error('503'))
    expect((await source.read()).error).toBeNull()
    clock = 20
    expect(await source.read()).toEqual({ value: 1, error: '503', since: new Date(20).toISOString(), loading: false })
    answer = async () => 2
    await source.again()
    expect(await source.read()).toMatchObject({ value: 2, error: null, since: null })
  })

  it('does not hold the page for a source that takes long', async () => {
    const source = createSource({ name: 'x', everyMs: 10, firstWaitMs: 5, load: () => new Promise<number>(() => undefined) })
    expect(await source.read()).toEqual({ value: null, error: null, since: null, loading: true })
  })

  it('shows what was kept before a restart at once, then says that the real reading is there', async () => {
    let answer: (value: number) => void = () => undefined
    const saved: number[] = []
    let told = 0
    const source = createSource({ name: 'x', everyMs: 10, load: () => new Promise<number>((resolve) => (answer = resolve)), kept: { read: async () => 1, save: async (value) => void saved.push(value) }, replaced: () => (told += 1) })
    expect(await source.read()).toMatchObject({ value: 1, loading: false })
    expect(told).toBe(0)
    answer(2)
    await new Promise((resolve) => setTimeout(resolve))
    expect(await source.read()).toMatchObject({ value: 2, loading: false })
    expect([told, saved]).toEqual([1, [2]])
  })

  it('reads for real when nothing was kept, or it cannot be read', async () => {
    let told = 0
    for (const read of [async () => null, async () => Promise.reject(new Error('broken'))]) {
      const source = createSource({ name: 'x', everyMs: 10, load: async () => 2, kept: { read, save: async () => undefined }, replaced: () => (told += 1) })
      expect(await source.read()).toMatchObject({ value: 2, loading: false })
    }
    expect(told).toBe(0)
  })
})
