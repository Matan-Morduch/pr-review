import { describe, expect, it } from 'vitest'
import type { DeskItem, DeskMarks } from '../hub/desk'
import { blockedJobs, blockedMerges, blockedProjects, coveredNotice, deskFromInbox, inboxKeyOf, inInboxOrder, needsYouOf, onePerPage, onPage } from './inboxDesk'
import { type InboxFacts, inboxOf, noFacts } from './inbox'
import { rowsInOrder } from './work/board'

const NOW = new Date('2026-12-13T12:00:00Z')
const REPO = 'anchor-g/mono'
const pr = (number: number) => ({ repo: REPO, number, title: `PR ${number}`, url: '', author: 'me', state: 'open' as const, draft: false, baseRef: 'master', headRef: `b${number}`, headSha: 's', additions: 1, deletions: 1, mergedAt: null, tickets: [], parent: null, status: 'asks' as const, detail: '', behindParent: false, hasSession: false })
const facts: InboxFacts = {
  ...noFacts(NOW.toISOString()),
  projects: [{ ticket: 'ANCR-1', title: '', url: '', tickets: [], prs: [pr(10)], teamPrs: [], error: null }],
  reviews: { [`pr:${REPO}#10`]: { cycle: 1, sentAt: NOW.toISOString(), finishedAt: NOW.toISOString(), repliedAt: '2026-12-13T11:00:00Z', approved: false, unread: true, questions: ['Keep it?'], done: 1, leftAsIs: 1, answered: 0 } },
  queue: [{ owner: 'anchor-g', repo: 'mono', number: 20, title: 'Fallback', state: 'stopped', note: 'conflicts', needsYou: true, queuedAt: '2026-12-13T09:00:00Z', checkedAt: null }],
  jobs: [{ id: 'j1', ticket: 'ANCR-1', kind: 'investigate', subject: 'ANCR-9', input: { bug: 'ANCR-9' }, state: 'done', by: 'app', createdAt: '2026-12-13T10:00:00Z', startedAt: null, finishedAt: null, result: { area: 'unclear', sure: false, summary: 'two causes' }, answer: null, seen: false }],
  reviewRequests: [{ repo: REPO, number: 30, title: 'Export', author: 'dana', at: '2026-12-13T08:00:00Z', lines: 10 }],
}
const inbox = inboxOf(facts)
const marks: DeskMarks = { since: '', marks: {} }
const legacy = (key: string, group: DeskItem['group'], extra: Partial<DeskItem> = {}): DeskItem => ({ key, kind: 'work', project: '', code: '', title: key, href: '', group, note: '', fresh: false, sig: '', at: '', snoozed: false, area: 'other', ...extra })
const desk = (items: DeskItem[] = [], with_: DeskMarks = marks) => deskFromInbox(inbox, items, with_, ['ANCR-1'], NOW)

describe('the Desk shows the Inbox', () => {
  it('has exactly the blocked rows under Needs you, whatever the Desk itself thought', () => {
    const items = desk([legacy('work:w-1', 'you'), legacy('work:w-2', 'working'), legacy('work:w-3', 'parked')])
    expect(items.filter((item) => item.group === 'you')).toHaveLength(inbox.count)
    expect(items.filter((item) => item.group === 'you').map((item) => inboxKeyOf(item.key))).toEqual(expect.arrayContaining(inbox.blocked.map((row) => row.key)))
    expect(items.filter((item) => item.group === 'new').map((item) => item.code)).toEqual(['#30'])
    expect(items.filter((item) => item.key.startsWith('work:')).map((item) => item.key)).toEqual(['work:w-2', 'work:w-3'])
  })

  it('an item opened earlier is not listed twice', () => expect(desk([legacy(`pr:${REPO}#10`, 'parked')]).some((item) => item.key.startsWith('pr:'))).toBe(false))

  it('the keys walk the rows in the order of the Work page, and only those', () => {
    const walked = inInboxOrder(desk([legacy('work:w-2', 'working')]).reverse(), inbox)
    expect(walked.map((item) => inboxKeyOf(item.key))).toEqual(rowsInOrder(inbox).map((row) => row.key))
    expect(walked).toHaveLength(inbox.blocked.length + inbox.fresh.length)
  })

  it('two rows of one PR are one stop for the keyboard', () => {
    const onTen = desk().filter((item) => onPage(item, `pr:${REPO}#10`))
    expect(onTen).toHaveLength(2)
    expect(onePerPage(onTen)).toHaveLength(1)
  })

  it('a row you opened is no longer marked as new until it says something else', () => {
    const [first] = desk().filter((item) => onPage(item, `pr:${REPO}#10`))
    expect(first.fresh).toBe(true)
    const seen = desk([], { since: '', marks: { [`pr:${REPO}#10`]: { seen: first.sig } } })
    expect(seen.find((item) => item.key === first.key)?.fresh).toBe(false)
  })
})

describe('counts of one page', () => {
  it('are parts of the same list', () => {
    expect([inbox.count, blockedMerges(inbox), blockedJobs(inbox)]).toEqual([4, 1, 1])
    expect([...blockedProjects(inbox)]).toEqual(['ANCR-1'])
    expect([blockedMerges(null), blockedProjects(null).size]).toEqual([0, 0])
  })

  it('every row of the old list leads somewhere', () => {
    const rows = needsYouOf(inbox.blocked)
    expect(rows.map((row) => row.action)).toEqual(['Resolve', 'Answer', 'Read', 'Open'])
    expect(rows.every((row) => row.href.startsWith('?'))).toBe(true)
  })

  it('the bell does not say twice what is in the list', () => {
    expect(coveredNotice('job:j1', inbox.blocked)).toBe(true)
    expect(coveredNotice('merge:anchor-g/mono#20', inbox.blocked)).toBe(true)
    expect(coveredNotice('merge:anchor-g/mono#21', inbox.blocked)).toBe(false)
    expect(coveredNotice('machine:updates', inbox.blocked)).toBe(false)
  })
})
