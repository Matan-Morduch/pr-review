import { describe, expect, it } from 'vitest'
import { anchorOf, splitMarkdown } from './planBlocks'
import {
  addMessage,
  addThread,
  approveProblem,
  deleteDraft,
  draftsOf,
  dropThread,
  editDraft,
  keepAnswer,
  markSent,
  markWarning,
  partCounts,
  type PlanThread,
  railLabel,
  reopen,
  resolve,
  REVIEW_OPENING,
  reviewMessage,
  threadPrompt,
  threadState,
  toComment,
  type WorkFacts,
} from './planThreads'

const AT = '2026-12-16T10:00:00.000Z'
const later = (minutes: number) => new Date(Date.parse(AT) + minutes * 60_000).toISOString()
const rows = splitMarkdown('spec', '# Resend all\n\nAdmins only.\n\nUp to 100 at once.')
const taskRows = splitMarkdown('tasks', '- [ ] T001 Find the overdue invoices')
const idle: WorkFacts = { running: false, queued: [], messages: [] }

const opened = (threads: PlanThread[] = [], id = 't1', part: PlanThread['part'] = 'spec', row = rows[1]) => addThread(threads, { id, part, anchor: anchorOf(row), at: AT })
const comment = (threads: PlanThread[], thread: string, id: string, text: string, at = later(1)) => addMessage(threads, thread, { id, role: 'me', kind: 'comment', text, at, sentAt: null })
const question = (threads: PlanThread[], thread: string, id: string, text: string, side: string) =>
  addMessage(addMessage(threads, thread, { id, role: 'me', kind: 'question', text, at: later(1) }), thread, { id: `${id}-a`, role: 'claude', kind: 'answer', text: '', at: later(1), side })

describe('a question on a row', () => {
  it('waits for the answer, then shows it', () => {
    const asked = question(opened(), 't1', 'm1', 'Why admins only?', 'side-1')
    expect(threadState(asked[0], idle)).toBe('answering')
    const answered = keepAnswer(asked, 'side-1', 'Because the ticket says so.', false, later(2))
    expect(answered[0].messages[1]).toMatchObject({ text: 'Because the ticket says so.', side: undefined })
    expect(threadState(answered[0], idle)).toBe('question')
  })
  it('keeps a failed answer as failed', () => {
    const failed = keepAnswer(question(opened(), 't1', 'm1', 'Why?', 'side-1'), 'side-1', 'The run stopped.', true, later(2))
    expect(failed[0].messages[1]).toMatchObject({ failed: true, text: 'The run stopped.' })
  })
  it('never blocks a part', () => {
    const asked = question(opened(), 't1', 'm1', 'Why?', 'side-1')
    expect(partCounts(asked, 'spec', idle)).toMatchObject({ open: 0, questions: 1 })
    expect(markWarning(asked, 'spec')).toBeNull()
  })
  it('asks the lead session from the row, with the thread so far, and forbids changes', () => {
    const answered = keepAnswer(question(opened(), 't1', 'm1', 'Why admins only?', 'side-1'), 'side-1', 'The ticket says so.', false, later(2))
    const prompt = threadPrompt(answered[0], 'And owners?', 'specs/resend-all')
    expect(prompt).toContain('spec part, in specs/resend-all/spec.md')
    expect(prompt).toContain('> Admins only.')
    expect(prompt).toContain('Matan asked: Why admins only?\nYou answered: The ticket says so.')
    expect(prompt).toContain('The question: And owners?')
    expect(prompt).toContain('do not change')
  })
})

describe('turning an answer into a change request', () => {
  it('adds a draft comment with the answer as its text', () => {
    const answered = keepAnswer(question(opened(), 't1', 'm1', 'Owners too?', 'side-1'), 'side-1', 'Owners should be able to resend too.', false, later(2))
    const made = toComment(answered, 't1', 'm1-a', 'c1', later(3))
    expect(made[0].messages.at(-1)).toMatchObject({ kind: 'comment', text: 'Owners should be able to resend too.', sentAt: null, from: 'm1-a' })
    expect(threadState(made[0], idle)).toBe('draft')
  })
  it('refuses an answer that is not there yet', () => {
    expect(() => toComment(question(opened(), 't1', 'm1', 'Why?', 'side-1'), 't1', 'm1-a', 'c1', later(3))).toThrow('no answer')
  })
})

describe('review comments', () => {
  const drafted = comment(comment(opened(opened(), 't2', 'tasks', taskRows[0]), 't1', 'c1', 'Owners too'), 't2', 'c2', 'Batch by 20')
  it('collect as drafts, per part and for the whole plan', () => {
    expect(draftsOf(drafted).map((entry) => entry.message.id)).toEqual(['c1', 'c2'])
    expect(draftsOf(drafted, 'tasks').map((entry) => entry.message.id)).toEqual(['c2'])
    expect(threadState(drafted[0], idle)).toBe('draft')
  })
  it('can be edited and deleted until they are sent', () => {
    expect(editDraft(drafted, 't1', 'c1', 'Owners and admins')[0].messages[0].text).toBe('Owners and admins')
    expect(deleteDraft(drafted, 't1', 'c1').map((thread) => thread.id)).toEqual(['t2'])
    const sent = markSent(drafted, ['c1'], later(5), false)
    expect(() => editDraft(sent, 't1', 'c1', 'x')).toThrow('already sent')
    expect(() => deleteDraft(sent, 't1', 'c1')).toThrow('already sent')
  })
  it('go to the lead in one message, each with its part, file and quoted row', () => {
    const text = reviewMessage(draftsOf(drafted), 'specs/resend-all')
    expect(text.startsWith(REVIEW_OPENING())).toBe(true)
    expect(text).toContain('2 comments')
    expect(text).toContain('1. Spec, specs/resend-all/spec.md, on this row:\n   > Admins only.\n   Owners too')
    expect(text).toContain('2. Tasks, specs/resend-all/tasks.md, on this row:\n   > T001 Find the overdue invoices\n   Batch by 20')
    expect(text).toContain('answer with the whole new slices list')
  })
  it('names a board or a slice instead of a file', () => {
    const boards = addThread([], { id: 't3', part: 'design', anchor: { doc: 'design', print: 'x', quote: 'The list', index: 0, copy: 0 }, at: AT })
    const text = reviewMessage(draftsOf(comment(boards, 't3', 'c3', 'Button on the right')), null)
    expect(text).toContain('1. Design, the board "The list" (read-only: change the spec where it should follow the design differently):\n   Button on the right')
  })
})

describe('what happens to a sent comment', () => {
  const drafted = comment(opened(), 't1', 'c1', 'Owners too')
  const sentAt = later(5)
  it('waits in the queue while the lead is busy, then works, then is addressed by its reply', () => {
    const queued = markSent(drafted, ['c1'], sentAt, true)
    const busy: WorkFacts = { running: true, queued: [{ text: `${REVIEW_OPENING()} 1 comment…`, at: later(5) }], messages: [] }
    expect(threadState(queued[0], busy)).toBe('queued')
    const earlierStep = { role: 'claude' as const, text: 'The plan step is done.', at: later(6) }
    expect(threadState(queued[0], { running: true, queued: [], messages: [earlierStep] })).toBe('working')
    const reply = { role: 'claude' as const, text: 'spec.md now lets owners resend.', at: later(9) }
    expect(threadState(queued[0], { running: false, queued: [], messages: [earlierStep, reply] })).toBe('addressed')
  })
  it('is addressed by the first reply when the lead was free', () => {
    const sent = markSent(drafted, ['c1'], sentAt, false)
    expect(threadState(sent[0], { running: true, queued: [], messages: [] })).toBe('working')
    expect(threadState(sent[0], { running: true, queued: [], messages: [{ role: 'claude', text: 'Done.', at: later(7) }] })).toBe('addressed')
    expect(threadState(sent[0], idle)).toBe('sent')
  })
  it('is resolved and reopened by you', () => {
    const sent = markSent(drafted, ['c1'], sentAt, false)
    const resolved = resolve(sent, 't1', later(10))
    expect(threadState(resolved[0], idle)).toBe('resolved')
    expect(partCounts(resolved, 'spec', idle).open).toBe(0)
    expect(threadState(reopen(resolved, 't1')[0], idle)).toBe('sent')
    expect(partCounts(reopen(resolved, 't1'), 'spec', idle).open).toBe(1)
  })
})

describe('a thread you do not want', () => {
  it('can be dropped while nothing of it went to the lead', () => {
    expect(dropThread(comment(opened(), 't1', 'c1', 'x'), 't1')).toEqual([])
    expect(() => dropThread(markSent(comment(opened(), 't1', 'c1', 'x'), ['c1'], later(2), false), 't1')).toThrow('sent')
    expect(() => dropThread(question(opened(), 't1', 'm1', 'Why?', 'side-1'), 't1')).toThrow('answering')
  })
})

describe('marks and the approval', () => {
  const drafted = comment(opened(), 't1', 'c1', 'Owners too')
  it('asks before Looks good while comments are open on the part', () => {
    expect(markWarning(drafted, 'spec')).toBe('1 open thread here, 1 not sent yet. Mark it anyway? It stays open.')
    expect(markWarning(drafted, 'tasks')).toBeNull()
    const two = markSent(comment(comment(opened(), 't1', 'c1', 'a'), 't1', 'c2', 'b'), ['c1', 'c2'], later(2), false)
    expect(markWarning(two, 'spec')).toBe('1 open thread here. Mark it anyway? It stays open.')
    expect(markWarning(resolve(two, 't1', later(3)), 'spec')).toBeNull()
  })
  it('holds the approval while a comment is not sent', () => {
    expect(approveProblem(drafted)).toBe('Send or delete the 1 comment you have not sent first.')
    expect(approveProblem(markSent(drafted, ['c1'], later(2), false))).toBeNull()
    expect(approveProblem([])).toBeNull()
  })
  it('says what each part needs in the rail', () => {
    expect(railLabel('unread', { open: 0, drafts: 0, questions: 0 })).toBe('To read')
    expect(railLabel('unread', { open: 2, drafts: 1, questions: 0 })).toBe('2 open threads')
    expect(railLabel('good', { open: 1, drafts: 0, questions: 0 })).toBe('Looks good · 1 open')
    expect(railLabel('changed', { open: 1, drafts: 0, questions: 0 })).toBe('Changed since you looked')
    expect(railLabel('asked', { open: 0, drafts: 0, questions: 0 })).toBe('Sent to Claude')
  })
})
