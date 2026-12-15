import { describe, expect, it } from 'vitest'
import { alertId, devtestBugId, idOfSearch, type IdSources, itemIds, NO_SOURCES, prId, readId, taskId } from './ids'

const work = (id: string, extra: Partial<IdSources['work'][number]> = {}): IdSources['work'][number] => ({ id, kind: 'ticket', ticket: null, archived: false, createdAt: '2026-12-01T00:00:00Z', links: [], ...extra })
const ids = (extra: Partial<IdSources>) => itemIds({ ...NO_SOURCES, ...extra })
const ALERT = 'https://anchor.slack.com/archives/C0601301CJV/p1765612345678900'

describe('ids', () => {
  it('names an alert by its channel and time, whatever the link carries after it', () => {
    expect(alertId(ALERT)).toBe('bug:alert:C0601301CJV:1765612345.678900')
    expect(alertId(`${ALERT}?thread_ts=1765612000.000100&cid=C0601301CJV`)).toBe(alertId(ALERT))
    expect(alertId('https://example.com/archives/C1/p1')).toBeNull()
  })

  it('reads the kind and the ticket back', () => {
    expect(readId('feature:ANCR-5737')).toEqual({ kind: 'feature', ticket: 'ANCR-5737' })
    expect(readId('bug:ANCR-9112')).toEqual({ kind: 'bug', ticket: 'ANCR-9112' })
    expect(readId('bug:dt:job-1:2')).toEqual({ kind: 'bug', ticket: null })
    expect(readId('task:imp:ANCR-5737:I-1')).toEqual({ kind: 'task', ticket: 'ANCR-5737' })
    expect(readId(prId('Anchor-G/mono', 7))).toEqual({ kind: 'pr', ticket: null })
    expect(readId('nothing')).toBeNull()
  })
})

describe('one item per ticket', () => {
  it('makes the ticket win over a work item and an orchestrator', () => {
    const found = ids({ projects: ['ANCR-5737'], work: [work('w-aaaaaa', { ticket: 'ANCR-5737' })] })
    expect(found.resolve('work:w-aaaaaa')).toBe('feature:ANCR-5737')
    expect([...found.items.keys()]).toEqual(['feature:ANCR-5737'])
    expect(found.items.get('feature:ANCR-5737')?.workId).toBe('w-aaaaaa')
  })

  it('keeps the newest unarchived work item as the primary one and the rest as earlier attempts', () => {
    const found = ids({
      work: [
        work('w-older0', { ticket: 'ANCR-1', createdAt: '2026-11-01T00:00:00Z' }),
        work('w-newest', { ticket: 'ANCR-1', createdAt: '2026-12-09T00:00:00Z', archived: true }),
        work('w-middle', { ticket: 'ANCR-1', createdAt: '2026-12-02T00:00:00Z' }),
      ],
    })
    expect(found.items.get('feature:ANCR-1')).toMatchObject({ workId: 'w-middle', earlierAttempts: ['w-older0', 'w-newest'] })
    expect(found.resolve('work:w-newest')).toBe('feature:ANCR-1')
  })

  it('a bug under two projects belongs to where it was seen first', () => {
    const found = ids({
      bugs: [
        { ticket: 'ANCR-9112', project: 'ANCR-8052', firstSeenAt: '2026-12-10T00:00:00Z' },
        { ticket: 'ANCR-9112', project: 'ANCR-5737', firstSeenAt: '2026-12-09T00:00:00Z' },
        { ticket: 'ANCR-9112', project: 'ANCR-6668', firstSeenAt: null },
      ],
    })
    expect(found.items.get('bug:ANCR-9112')).toMatchObject({ project: 'ANCR-5737', alsoUnder: ['ANCR-8052', 'ANCR-6668'] })
  })

  it('a ticket known as a bug is a bug, also when it was added as a project', () => {
    const found = ids({ projects: ['ANCR-9078'], work: [work('w-alert0', { kind: 'alert', fixTicket: 'ANCR-9078', links: [{ url: ALERT }] })] })
    expect(found.ofTicket('ancr-9078')).toBe('bug:ANCR-9078')
    expect(found.resolve('feature:ANCR-9078')).toBe('bug:ANCR-9078')
    expect(found.resolve(alertId(ALERT)!)).toBe('bug:ANCR-9078')
  })

  it('an alert without a ticket is named by its message, and the work item is its alias', () => {
    const found = ids({ work: [work('w-alert0', { kind: 'alert', links: [{ url: 'https://linear.app/x' }, { url: ALERT }] })], alerts: [{ link: ALERT }] })
    expect(found.resolve('work:w-alert0')).toBe(alertId(ALERT))
    expect(found.items.size).toBe(1)
  })

  it('a dev-test bug takes its ticket’s id when it gets one, and the old id still finds it', () => {
    const before = ids({ devtestBugs: [{ job: 'job-1', index: 0, ticket: null }] })
    expect(before.resolve(devtestBugId('job-1', 0))).toBe('bug:dt:job-1:0')
    const after = ids({ devtestBugs: [{ job: 'job-1', index: 0, ticket: 'ANCR-9131' }] })
    expect(after.resolve('bug:dt:job-1:0')).toBe('bug:ANCR-9131')
    expect(after.items.get('bug:ANCR-9131')?.aliases).toContain('bug:dt:job-1:0')
  })

  it('improvement ids are only unique per project', () => {
    const found = ids({ improvements: [{ project: 'ANCR-1', id: 'I-1' }, { project: 'ANCR-2', id: 'I-1' }] })
    expect([...found.items.keys()]).toEqual([taskId('ANCR-1', 'I-1'), taskId('ANCR-2', 'I-1')])
  })

  it('work without a ticket keeps its own id and kind', () => {
    const found = ids({ work: [work('w-idea00', { kind: 'idea' }), work('w-task00', { kind: 'task' })] })
    expect([...found.items.values()].map((item) => [item.id, item.kind])).toEqual([['work:w-idea00', 'idea'], ['work:w-task00', 'task']])
  })

  it('answers with the id itself when nothing is known about it', () => expect(ids({}).resolve('work:w-gone00')).toBe('work:w-gone00'))
})

describe('old addresses', () => {
  it.each([
    ['?pr=anchor-g%2Fmono%2314737&view=review', 'pr:anchor-g/mono#14737'],
    ['?pr=14737', null],
    ['?work=w-abc123', 'work:w-abc123'],
    ['?project=ancr-5737', 'feature:ANCR-5737'],
    ['?project=ANCR-5737&bug=job-dt-1.2', 'bug:dt:job-dt-1:2'],
    ['?project=ANCR-5737&ticket=ANCR-9112', 'bug:ANCR-9112'],
    ['?project=ANCR-5737&improvement=I-3', 'task:imp:ANCR-5737:I-3'],
    ['?today=1', null],
  ])('%s', (search, id) => expect(idOfSearch(search)).toBe(id))
})

describe('work you put under a project', () => {
  it('belongs to that project, also as a bug from Slack', () => {
    const found = ids({ projects: ['ANCR-8052'], work: [work('w-placed', { kind: 'alert', project: 'ANCR-8052', links: [{ url: ALERT }] }), work('w-alone0', { kind: 'task' })] })
    expect(found.items.get(alertId(ALERT) ?? '')?.project).toBe('ANCR-8052')
    expect(found.resolve('work:w-placed')).toBe(alertId(ALERT))
    expect(found.items.get('work:w-alone0')?.project).toBeNull()
  })
})
