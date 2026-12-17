import { describe, expect, it } from 'vitest'
import {
  type LocalReview,
  keepingPrs,
  filterLabel,
  hiddenStatuses,
  type PrStatus,
  showingStatuses,
  mentionsTicket,
  nextUp,
  NO_LOCAL,
  ownStatus,
  parallelGroups,
  prFromUrl,
  restackPlan,
  shapeOf,
  summaryOf,
  TICKET_ID,
  treeRows,
  withParentsAndStatus, bugDetailOf, throughTheApp, ticketsOfPr } from './hub'

const open = { state: 'open' as const, headSha: 'aaaaaaa1' }
const local = (patch: Partial<LocalReview>): LocalReview => ({ ...NO_LOCAL, ...patch })
const cycle = (number: number, sentAt: string | null, finishedAt: string | null, comments = 0) => ({ number, sentAt, finishedAt, comments })

describe('own status of a PR', () => {
  it('says Claude waits for an answer while an ask is open, but not while Claude is working', () => {
    expect(ownStatus(open, local({ cycles: [cycle(1, 't1', 't2'), cycle(2, null, null)], asks: 2 }), null).status).toBe('asks')
    expect(ownStatus(open, local({ cycles: [cycle(1, 't1', 't2'), cycle(2, 't3', null)], asks: 2 }), null).status).toBe('claude')
    expect(ownStatus(open, local({ cycles: [cycle(1, 't1', 't2'), cycle(2, null, null)], asks: 0 }), null).status).toBe('review')
    expect(ownStatus(open, local({ cycles: [cycle(1, 't1', 't2'), cycle(2, null, null)], asks: 0, ordering: true }), null).status).toBe('ordering')
    expect(ownStatus(open, local({ cycles: [cycle(1, 't1', null)], ordering: true }), null).status).toBe('claude')
  })

  it('takes merged and closed from GitHub first', () => {
    expect(ownStatus({ ...open, state: 'merged' }, local({ approval: { sha: 'x', fingerprint: 'f', at: '' } }), null).status).toBe('merged')
    expect(ownStatus({ ...open, state: 'closed' }, NO_LOCAL, null).status).toBe('closed')
  })

  it('stays approved on the same commit, or on a new commit with the same diff', () => {
    const approved = local({ approval: { sha: 'aaaaaaa1', fingerprint: 'f1', at: '' } })
    expect(ownStatus(open, approved, null)).toEqual({ status: 'approved', detail: 'approved at aaaaaaa' })
    expect(ownStatus({ ...open, headSha: 'bbbbbbb2' }, approved, 'f1').status).toBe('approved')
    expect(ownStatus({ ...open, headSha: 'bbbbbbb2' }, approved, 'f2').status).toBe('changed')
    expect(ownStatus({ ...open, headSha: 'bbbbbbb2' }, approved, null).status).toBe('changed')
  })

  it('is with Claude while a review is sent or answered, and in review otherwise', () => {
    expect(ownStatus(open, local({ cycles: [cycle(1, 't', null)] }), null)).toEqual({ status: 'claude', detail: 'cycle 1 sent · Claude is working' })
    expect(ownStatus(open, local({ cycles: [cycle(1, 't', 't')] }), null).detail).toBe('cycle 1 answered · replies to read')
    expect(ownStatus(open, local({ cycles: [cycle(1, 't', 't'), cycle(2, null, null, 2)], viewedLines: 40 }), null)).toEqual({
      status: 'review',
      detail: 'cycle 2 · some lines viewed · 2 comments not sent',
    })
    expect(ownStatus(open, local({ viewedLines: 3 }), null).status).toBe('review')
    expect(ownStatus(open, NO_LOCAL, null).status).toBe('untouched')
  })
})

const pr = (number: number, headRef: string, baseRef: string, state: 'open' | 'merged' | 'closed' = 'open') => ({ number, headRef, baseRef, state })
const stack = [pr(1, 'a', 'master'), pr(2, 'b', 'a'), pr(3, 'c', 'b'), pr(4, 'd', 'b'), pr(5, 'e', 'elsewhere')]

describe('stack shape and unlocking', () => {
  it('links each PR to the PR its base branch belongs to, and unlocks children of done parents', () => {
    const own = (status: string) => ({ status: status as 'approved', detail: '' })
    const result = withParentsAndStatus(stack, (entry) => own(entry.number === 1 ? 'approved' : 'untouched'))
    expect(result.map((entry) => [entry.number, entry.parent, entry.status])).toEqual([
      [1, null, 'approved'],
      [2, 1, 'ready'],
      [3, 2, 'waiting'],
      [4, 2, 'waiting'],
      [5, null, 'ready'],
    ])
    expect(result[2].detail).toBe('waiting for #2')
    expect(result[4].detail).toBe('based on elsewhere')
  })

  it('does not hang a PR under a closed one', () => {
    const result = withParentsAndStatus([pr(1, 'a', 'master', 'closed'), pr(2, 'b', 'a')], () => ({ status: 'untouched', detail: '' }))
    expect(result[1].parent).toBeNull()
  })

  it('keeps a PR under its merged parent after GitHub moved it to the base of that parent', () => {
    const merged = [
      pr(0, 'spec', 'master'),
      pr(1, 'a', 'spec', 'merged'),
      { ...pr(2, 'b', 'spec', 'merged'), movedOffRef: 'a' },
      { ...pr(3, 'c', 'spec'), movedOffRef: 'b' },
      { ...pr(4, 'd', 'spec'), movedOffRef: 'gone' },
      pr(5, 'e', 'spec'),
      { ...pr(6, 'f', 'e'), movedOffRef: 'a' },
    ]
    const result = withParentsAndStatus(merged, (entry) => ({ status: entry.state === 'merged' ? 'merged' : 'untouched', detail: '' }))
    expect(result.map((entry) => [entry.number, entry.parent])).toEqual([
      [0, null],
      [1, 0],
      [2, 1],
      [3, 2],
      [4, 0],
      [5, 0],
      [6, 1],
    ])
    expect(result[3].status).toBe('ready')
    expect(result[3].detail).toBe('parent #2 is done')
  })

  it('does not hang a PR under an open PR it was moved off', () => {
    const result = withParentsAndStatus([pr(1, 'a', 'spec'), { ...pr(2, 'b', 'spec'), movedOffRef: 'a' }], () => ({ status: 'untouched', detail: '' }))
    expect(result[1].parent).toBeNull()
  })

  it('lays the tree out depth first with rail guides', () => {
    const rows = treeRows(withParentsAndStatus(stack, () => ({ status: 'untouched', detail: '' })))
    expect(rows.map((row) => [row.pr.number, row.depth, row.last])).toEqual([
      [1, 0, false],
      [2, 1, true],
      [3, 2, false],
      [4, 2, true],
      [5, 0, true],
    ])
    expect(rows[2].guides).toEqual([true, false])
  })

  it('groups siblings that can be reviewed at the same time', () => {
    const prs = [
      { number: 1, parent: null, status: 'approved' as const },
      { number: 2, parent: 1, status: 'review' as const },
      { number: 3, parent: 1, status: 'ready' as const },
      { number: 4, parent: 1, status: 'waiting' as const },
      { number: 5, parent: 2, status: 'ready' as const },
    ]
    expect(parallelGroups(prs).map((group) => group.map((entry) => entry.number))).toEqual([[2, 3]])
    expect(shapeOf(prs)).toBe('tree, 2 reviewable in parallel')
    expect(shapeOf([{ number: 1, parent: null, status: 'ready' }, { number: 2, parent: 1, status: 'waiting' }])).toBe('one line of 2')
    expect(summaryOf(prs)).toBe('5 PRs · 1 approved · 1 in review · 2 ready · 1 waiting')
    expect(nextUp(prs)?.number).toBe(2)
    expect(nextUp([{ number: 9, status: 'waiting' }])).toBeNull()
  })

  it('plans a restack for every PR behind its parent and everything built on those, bottom first', () => {
    const prs = [
      { number: 1, parent: null, behindParent: false, state: 'open' },
      { number: 2, parent: 1, behindParent: true, state: 'open' },
      { number: 3, parent: 2, behindParent: false, state: 'open' },
      { number: 4, parent: 1, behindParent: false, state: 'open' },
      { number: 5, parent: 2, behindParent: false, state: 'merged' },
    ]
    expect(restackPlan(prs).map((step) => [step.pr.number, step.onto.number])).toEqual([
      [2, 1],
      [3, 2],
    ])
  })

  it('moves the PRs on a merged root onto its base, without the root\'s commits, and restacks everything above them', () => {
    const plan = restackPlan([
      { number: 1, parent: null, basePr: null, behindParent: false, state: 'merged' },
      { number: 2, parent: 1, basePr: null, behindParent: false, onMergedParent: true, state: 'open' },
      { number: 3, parent: 2, basePr: 2, behindParent: false, state: 'open' },
      { number: 4, parent: 3, basePr: 3, behindParent: false, state: 'open' },
    ])
    expect(plan.map((step) => [step.pr.number, step.onto.number, step.ontoMerged === true])).toEqual([
      [2, 1, true],
      [3, 2, false],
      [4, 3, false],
    ])
  })

  it('leaves a PR on a merged root alone once it no longer carries the root\'s commits', () => {
    expect(
      restackPlan([
        { number: 1, parent: null, basePr: null, behindParent: false, state: 'merged' },
        { number: 2, parent: 1, basePr: null, behindParent: false, onMergedParent: false, state: 'open' },
        { number: 3, parent: 2, basePr: 2, behindParent: false, state: 'open' },
      ]),
    ).toEqual([])
  })

  it('restacks a PR under a merged parent onto the open PR its base branch belongs to', () => {
    const plan = restackPlan([
      { number: 1, parent: null, basePr: null, behindParent: false, state: 'open' },
      { number: 2, parent: 1, basePr: 1, behindParent: false, state: 'merged' },
      { number: 3, parent: 2, basePr: 1, behindParent: true, state: 'open' },
      { number: 4, parent: 3, basePr: 3, behindParent: false, state: 'open' },
      { number: 5, parent: 2, basePr: 1, behindParent: false, state: 'open' },
    ])
    expect(plan.map((step) => [step.pr.number, step.onto.number])).toEqual([
      [3, 1],
      [4, 3],
    ])
  })
})

describe('ticket matching', () => {
  it('finds a ticket id in a PR title without matching longer numbers', () => {
    expect(mentionsTicket('feat(x): [ANCR-805] thing', 'ANCR-805')).toBe(true)
    expect(mentionsTicket('feat(x): [ANCR-8052] thing', 'ANCR-805')).toBe(false)
    expect(mentionsTicket('ancr-805 lower case', 'ANCR-805')).toBe(true)
    expect(TICKET_ID.test('ANCR-8052')).toBe(true)
    expect(TICKET_ID.test('ANCR-8052; rm')).toBe(false)
  })

  it('reads repo and number from a GitHub PR link only', () => {
    expect(prFromUrl('https://github.com/anchor-g/mono/pull/13380')).toEqual({ repo: 'anchor-g/mono', number: 13380 })
    expect(prFromUrl('https://claude.ai/artifact/abc')).toBeNull()
  })
})

describe('linear and restack', () => {
  it('turns a Linear parent ticket into parent + sub-tickets with their linked PRs', async () => {
    const { ticketsFromLinear } = await import('../../server/hub.ts')
    const issue = (identifier: string, urls: string[]) => ({
      identifier,
      title: `title of ${identifier}`,
      url: `https://linear.app/x/issue/${identifier}`,
      state: { name: 'In Progress', type: 'started' },
      attachments: { nodes: urls.map((url) => ({ url })) },
    })
    const tickets = ticketsFromLinear({
      ...issue('ANCR-1', ['https://github.com/o/r/pull/10', 'https://claude.ai/artifact/abc']),
      children: { nodes: [issue('ANCR-2', ['https://github.com/o/r/pull/11']), issue('ANCR-3', [])] },
    })
    expect(tickets.map((ticket) => [ticket.id, ticket.stateType, ticket.links])).toEqual([
      ['ANCR-1', 'started', [{ repo: 'o/r', number: 10 }]],
      ['ANCR-2', 'started', [{ repo: 'o/r', number: 11 }]],
      ['ANCR-3', 'started', []],
    ])
  })

  it('asks GitHub for a big project in several small queries, never one giant one', async () => {
    const { prQueries } = await import('../../server/hub.ts')
    const tickets = Array.from({ length: 20 }, (_, position) => ({
      id: `ANCR-${position}`,
      title: '',
      state: '',
      stateType: '',
      url: '',
      links: Array.from({ length: 10 }, (_, link) => ({ repo: 'o/r', number: position * 10 + link + 1 })),
    }))
    const queries = prQueries('o/r', tickets)
    const count = (query: string, pattern: RegExp) => query.match(pattern)?.length ?? 0
    expect(queries.length).toBe(8)
    expect(queries.filter((query) => query.includes('viewer { login }')).length).toBe(1)
    expect(queries[0]).toContain('viewer { login }')
    expect(Math.max(...queries.map((query) => count(query, /: search\(/g)))).toBe(8)
    expect(Math.max(...queries.map((query) => count(query, /: pullRequest\(/g)))).toBe(40)
    expect(queries.reduce((sum, query) => sum + count(query, /: search\(/g), 0)).toBe(20)
    expect(queries.reduce((sum, query) => sum + count(query, /: pullRequest\(/g), 0)).toBe(200)
  })

  it('writes a restack request in order, with lease pushes and a stop on conflict', async () => {
    const { restackPrompt } = await import('./prompts')
    const prompt = restackPrompt('o/r', [
      { pr: { number: 2, headRef: 'b' }, onto: { number: 1, headRef: 'a' } },
      { pr: { number: 3, headRef: 'c' }, onto: { number: 2, headRef: 'b' } },
    ])
    expect(prompt).toContain('1. PR #2, branch `b` — rebase onto `origin/a` (PR #1).')
    expect(prompt).toContain('2. PR #3, branch `c` — rebase onto `origin/b` (PR #2).')
    expect(prompt).toContain('--force-with-lease')
    expect(prompt).toContain('stop the whole run there')
    expect(prompt).toContain('no depth flags')
  })

  it('moves a PR off its merged parent: onto the parent\'s base, without the parent\'s commits, then retargets the PR', async () => {
    const { restackPrompt } = await import('./prompts')
    const prompt = restackPrompt('o/r', [{ pr: { number: 2, headRef: 'b' }, onto: { number: 1, headRef: 'a', baseRef: 'master', headSha: 'abc123' }, ontoMerged: true }])
    expect(prompt).toContain('its parent PR #1 is merged')
    expect(prompt).toContain('`git rebase --onto origin/master abc123 b`')
    expect(prompt).toContain('`git fetch origin pull/1/head`')
    expect(prompt).not.toContain('when the branch still contains that commit')
    expect(prompt).toContain('gh pr view 1 --json commits')
    expect(prompt).toContain('`gh pr edit 2 --base master`')
    expect(prompt).toContain('except where a step says so')
  })

  it('moves a PR built on one that moved earlier in the same run off that PR\'s old head, so the old commits are not replayed', async () => {
    const { restackPrompt } = await import('./prompts')
    const prompt = restackPrompt('o/r', [
      { pr: { number: 2, headRef: 'b', headSha: 'old2' }, onto: { number: 1, headRef: 'a', baseRef: 'master', headSha: 'abc123' }, ontoMerged: true },
      { pr: { number: 3, headRef: 'c' }, onto: { number: 2, headRef: 'b', headSha: 'old2' } },
    ])
    expect(prompt).toContain('2. PR #3, branch `c` — rebase onto `origin/b` (PR #2), which step 1 moved: `git rebase --onto origin/b old2 c`.')
  })
})

describe('status filter', () => {
  const pr = (number: number, parent: number | null, status: PrStatus) => ({ number, parent, status })
  const stack = [pr(1, null, 'merged'), pr(2, 1, 'closed'), pr(3, 2, 'review'), pr(4, 3, 'waiting'), pr(5, 1, 'merged')]

  it('returns the same list when nothing is hidden', () => {
    expect(showingStatuses(stack, [])).toBe(stack)
  })

  it('drops hidden statuses and hangs a PR under its nearest shown ancestor', () => {
    expect(showingStatuses(stack, ['closed'])).toEqual([pr(1, null, 'merged'), pr(3, 1, 'review'), pr(4, 3, 'waiting'), pr(5, 1, 'merged')])
    expect(showingStatuses(stack, ['merged', 'closed'])).toEqual([pr(3, null, 'review'), pr(4, 3, 'waiting')])
  })

  it('keeps the PR that is open on screen even when its status is hidden', () => {
    expect(showingStatuses(stack, ['merged', 'closed'], 2).map((entry) => [entry.number, entry.parent])).toEqual([
      [2, null],
      [3, 2],
      [4, 3],
    ])
  })

  it('shows everything when nothing is chosen, otherwise only the chosen statuses', () => {
    expect(hiddenStatuses([])).toEqual([])
    expect(hiddenStatuses(['ready', 'waiting'])).toEqual(['merged', 'closed', 'queued', 'approved', 'changed', 'asks', 'claude', 'ordering', 'review'])
    expect(hiddenStatuses(['review'])).not.toContain('ordering')
    expect(hiddenStatuses(['approved'])).not.toContain('queued')
    expect(filterLabel([])).toBe('All statuses')
    expect(filterLabel(['waiting', 'ready'])).toBe('Ready, Waiting')
    expect(filterLabel(['waiting', 'ready', 'review'])).toBe('3 statuses')
  })
})

describe('page history', () => {
  it('knows where the page sits so the arrows can turn off at either end', async () => {
    const { placeOf } = await import('../lib/pageHistory')
    expect(placeOf(null, null)).toEqual({ index: 0, last: 0 })
    expect(placeOf(null, { index: 2, last: 5 })).toEqual({ index: 3, last: 3 })
    expect(placeOf(1, { index: 3, last: 3 })).toEqual({ index: 1, last: 3 })
    expect(placeOf(4, null)).toEqual({ index: 4, last: 4 })
  })

  it('keeps links to other screens of the app inside the app, and lets the rest through', async () => {
    const { isInAppLink } = await import('../lib/pageHistory')
    const here = { origin: 'http://localhost:5199', pathname: '/' }
    expect(isInAppLink('?project=ANCR-1', here)).toBe('?project=ANCR-1')
    expect(isInAppLink('http://localhost:5199/?pr=o%2Fr%231&tab=files', here)).toBe('?pr=o%2Fr%231&tab=files')
    expect(isInAppLink('?', here)).toBe('')
    expect(isInAppLink('https://github.com/o/r/pull/1', here)).toBeNull()
    expect(isInAppLink('http://localhost:5199/api/hub', here)).toBeNull()
    expect(isInAppLink('#section', here)).toBeNull()
  })

  it('spots links that open a PR, so hovering one can load it ahead of the click', async () => {
    const { prOfLink } = await import('../lib/pageHistory')
    const here = { origin: 'http://localhost:5199', pathname: '/' }
    expect(prOfLink('?pr=o%2Fr%231&tab=files', here)).toBe('o/r#1')
    expect(prOfLink('?project=ANCR-1', here)).toBeNull()
    expect(prOfLink('https://github.com/o/r/pull/1', here)).toBeNull()
  })
})

describe('improving the tool', () => {
  const note = (pr: string, id: number, createdAt: string) => ({
    pr,
    id,
    cycle: 1,
    sectionId: 's',
    sectionTitle: 'Step',
    step: 1,
    of: 3,
    text: `note ${id}`,
    createdAt,
  })
  const notes = [note('o/r#1', 1, '2026-01-01T10:00:00Z'), note('o/r#2', 1, '2026-01-03T10:00:00Z'), note('o/r#1', 2, '2026-01-02T10:00:00Z')]

  it('keeps handled notes out of the notes and in the history', async () => {
    const { noteKey, notesSummary, reviewedNotes, splitNotes } = await import('./improve')
    const handled = { [noteKey(notes[0])]: '2026-01-04T00:00:00Z' }
    const { open, history } = splitNotes(notes, handled)
    expect(open.map(noteKey)).toEqual(['o/r#2:1', 'o/r#1:2'])
    expect(history.map(noteKey)).toEqual(['o/r#1:1'])
    expect(reviewedNotes(open, '2026-01-02T12:00:00Z').map(noteKey)).toEqual(['o/r#1:2'])
    expect(reviewedNotes(open, null)).toEqual([])
    expect(notesSummary(notes, '2026-01-02T12:00:00Z', handled)).toBe('2 notes from 2 PRs · 1 new since the last review · 1 in history')
    expect(notesSummary(notes, null, Object.fromEntries(notes.map((entry) => [noteKey(entry), 'x'])))).toBe('No new notes · 3 in history')
  })

  it('tells which notes came after the last feedback review', async () => {
    const { newNotes, notesSummary } = await import('./improve')
    expect(newNotes(notes, null).length).toBe(3)
    expect(newNotes(notes, '2026-01-02T12:00:00Z').map((entry) => entry.pr)).toEqual(['o/r#2'])
    expect(notesSummary([], null)).toBe('No notes yet')
    expect(notesSummary(notes, null)).toBe('3 notes from 2 PRs · never reviewed')
    expect(notesSummary(notes, '2026-01-02T12:00:00Z')).toBe('3 notes from 2 PRs · 1 new since the last review')
    expect(notesSummary(notes, '2026-02-01T00:00:00Z')).toBe('3 notes from 2 PRs · all reviewed')
  })

  it('groups notes by PR, newest first', async () => {
    const { notesByPr } = await import('./improve')
    expect(notesByPr(notes).map(([pr, group]) => [pr, group.map((entry) => entry.id)])).toEqual([
      ['o/r#2', [1]],
      ['o/r#1', [2, 1]],
    ])
  })

  it('asks for ideas only and hands over the rules, the readme and every session', async () => {
    const { improvePrompt } = await import('./improve')
    const prompt = improvePrompt({ again: false, noteCount: 3, readme: 'README TEXT', reports: ['REPORT ONE', 'REPORT TWO'], skills: [{ name: 'skills/a.md', text: 'RULE TEXT' }] })
    expect(prompt).toContain('3 notes about the TOOL')
    expect(prompt).toContain('do not edit, create or delete any file for it')
    expect(prompt).toContain('When I tell you to implement something, do not edit files either')
    expect(prompt).not.toContain('python3 scripts/pending-runs.py')
    expect(prompt).toContain('=== RULE FILE: skills/a.md ===\n\nRULE TEXT')
    expect(prompt).toContain('README TEXT')
    expect(prompt).toContain('REPORT ONE')
    expect(prompt).toContain('REPORT TWO')
    expect(improvePrompt({ again: true, noteCount: 1, readme: '', reports: [], skills: [] })).toContain('Run the feedback review again')
  })

  it('hands an earlier conversation over to a session in the repo', async () => {
    const { handOver } = await import('./improve')
    const prompt = handOver([{ role: 'me', text: 'Run feedback review', at: 't1' }, { role: 'claude', text: 'IDEAS', at: 't2' }], 'implement idea 2')
    expect(prompt).toContain('--- CLAUDE (t2) ---\nIDEAS')
    expect(prompt.endsWith('implement idea 2')).toBe(true)
    expect(prompt).toContain('inside its repo')
    expect(prompt).toContain('You give ideas only: never edit, create or delete a file')
  })
})

describe('drawer tree', () => {
  it('keeps the stack shape inside one ticket, skipping PRs that belong to another ticket', () => {
    const prs = [
      { number: 1, parent: null },
      { number: 2, parent: 1 },
      { number: 3, parent: 2 },
      { number: 4, parent: 2 },
      { number: 5, parent: 4 },
    ]
    const inTicket = new Set([1, 3, 4, 5])
    const rows = treeRows(keepingPrs(prs, (pr) => inTicket.has(pr.number)))
    expect(rows.map((row) => [row.pr.number, row.depth])).toEqual([
      [1, 0],
      [3, 1],
      [4, 1],
      [5, 2],
    ])
  })
})

describe('explain diff', () => {
  it('asks for the repo skill, read-only, delivered as one file with no network', async () => {
    const { explainPrompt } = await import('../review/explainPrompt')
    const prompt = explainPrompt({ repo: 'o/r', number: 7, title: 'a change', baseRef: 'master', headSha: 'abc1234', outputPath: '/home/me/pr-review-explain/o__r__7.html' })
    expect(prompt).toContain('.claude/skills/explain-diff/SKILL.md')
    expect(prompt).toContain('gh pr diff 7')
    expect(prompt).toContain('base `master`, head commit abc1234')
    expect(prompt).toContain('exactly `/home/me/pr-review-explain/o__r__7.html`')
    expect(prompt).toContain('Do NOT use the Artifact tool')
    expect(prompt).toContain('Do not edit, stage, commit or push')
    expect(prompt).toContain('no external fonts, images, stylesheets, scripts or CDN links')
  })
})

describe('request queue', () => {
  it('tells a request its place in line, first come first served', async () => {
    const { placeInQueue } = await import('../review/queue')
    const queue = [{ kind: 'ask:5' }, { kind: 'reply:2' }, { kind: 'ask:9' }]
    expect(placeInQueue(queue, 'ask:5')).toBe(1)
    expect(placeInQueue(queue, 'ask:9')).toBe(3)
    expect(placeInQueue(queue, 'ask:1')).toBeNull()
    expect(placeInQueue([], 'ask:5')).toBeNull()
  })
})

describe('shortcuts', () => {
  const press = (code: string, mods: Partial<{ metaKey: boolean; ctrlKey: boolean; altKey: boolean; shiftKey: boolean }> = {}) => ({
    code,
    metaKey: false,
    ctrlKey: false,
    altKey: false,
    shiftKey: false,
    ...mods,
  })

  it('fires only on the exact combination, default or chosen', async () => {
    const { comboMatches, comboOf, comboFromEvent } = await import('../lib/shortcuts')
    expect(comboMatches(comboOf({}, 'drawer'), press('KeyB', { metaKey: true }))).toBe(true)
    expect(comboMatches(comboOf({}, 'drawer'), press('KeyB'))).toBe(false)
    expect(comboMatches(comboOf({}, 'drawer'), press('KeyB', { metaKey: true, shiftKey: true }))).toBe(false)
    const chosen = { drawer: comboFromEvent(press('KeyE', { metaKey: true, shiftKey: true })) }
    expect(comboMatches(comboOf(chosen, 'drawer'), press('KeyE', { metaKey: true, shiftKey: true }))).toBe(true)
    expect(comboMatches(comboOf(chosen, 'drawer'), press('KeyB', { metaKey: true }))).toBe(false)
    expect(comboMatches(comboOf({ drawer: null }, 'drawer'), press('KeyB', { metaKey: true }))).toBe(false)
    expect(comboFromEvent(press('MetaLeft', { metaKey: true }))).toBeNull()
  })

  it('labels combinations and flags a typing-safe one', async () => {
    const { comboLabel, comboOf, worksWhileTyping } = await import('../lib/shortcuts')
    expect(comboLabel(comboOf({}, 'drawer'))).toBe('⌘B')
    expect(comboLabel(comboOf({}, 'stepBack'))).toBe('⌥⌘←')
    expect(comboLabel(comboOf({}, 'findPrev'))).toBe('⇧⌘G')
    expect(comboLabel(null)).toBe('No shortcut')
    expect(worksWhileTyping(comboOf({}, 'fullScreen'))).toBe(false)
    expect(worksWhileTyping(comboOf({}, 'fullScreenAlt'))).toBe(true)
  })

  it('reports clashes, except the pairs that share a key on purpose', async () => {
    const { clashesOf, comboOf } = await import('../lib/shortcuts')
    expect(clashesOf({}, 'commentLine')).toEqual([])
    expect(clashesOf({ askLine: comboOf({}, 'nextStep') }, 'askLine')).toEqual(['nextStep'])
    expect(clashesOf({}, 'inboxDown')).toEqual([])
    expect(clashesOf({ inboxDown: comboOf({}, 'deskDone') }, 'inboxDown')).toEqual(['deskDone'])
  })

  it('keeps old drawer and history choices, and drops broken stored values', async () => {
    const { comboLabel, comboOf, readChoices } = await import('../lib/shortcuts')
    const old = readChoices({ historyKeys: 'ctrlMinus', drawerKey: 'off' })
    expect(comboLabel(comboOf(old, 'stepBack'))).toBe('⌃-')
    expect(comboLabel(comboOf(old, 'stepForward'))).toBe('⌃⇧-')
    expect(comboOf(old, 'drawer')).toBeNull()
    expect(readChoices({ historyKeys: 'altMetaArrows', drawerKey: 'metaB' })).toEqual({})
    expect(readChoices({ shortcuts: { nextStep: 'x', nope: null, askLine: null } })).toEqual({ askLine: null })
  })

  it('has a title and a group for every shortcut, so each one shows up in settings', async () => {
    const { SHORTCUT_GROUPS, SHORTCUT_IDS, SHORTCUTS } = await import('../lib/shortcuts')
    for (const id of SHORTCUT_IDS) {
      expect(SHORTCUTS[id].title).not.toBe('')
      expect(SHORTCUT_GROUPS).toContain(SHORTCUTS[id].group)
    }
  })
})

describe('a bug ticket in full', () => {
  const comment = (id: string, createdAt: string, parent: string | null = null) => ({ id, body: `text ${id}`, createdAt, user: { name: 'Dana' }, parent: parent ? { id: parent } : null })
  const issue = { identifier: 'SHOP-9', title: 'Totals wrong', url: 'https://linear.app/x', description: null, createdAt: '2026-12-01T10:00:00.000Z', state: { name: 'Failed QA' }, creator: null, assignee: { name: 'Matan' }, comments: { nodes: [comment('c', '2026-12-03T10:00:00.000Z'), comment('b', '2026-12-04T10:00:00.000Z', 'a'), comment('a', '2026-12-02T10:00:00.000Z')] } }

  it('lists the comments oldest first, each reply right under the comment it answers', () => {
    expect(bugDetailOf(issue).comments.map((entry) => [entry.id, entry.replyTo])).toEqual([['a', null], ['b', 'a'], ['c', null]])
  })

  it('shows an empty description and an unknown creator as such', () => {
    expect(bugDetailOf(issue)).toMatchObject({ id: 'SHOP-9', description: '', creator: null, assignee: 'Matan', state: 'Failed QA' })
  })
})

describe('pictures of a Linear ticket', () => {
  const file = '/3baa9607-3d5d-4ec1-b03a-527bd44168ab/3a7dbe7c-a276-4d58-a497-5fc9b2120481/5124b448-1406-49bc-a3b1-fb667c868aca'

  it('are loaded through the app, because Linear only serves them to a logged-in reader', () => {
    expect(throughTheApp(`![shot](https://uploads.linear.app${file}?signature=abc.def) text`)).toBe(`![shot](/api/automation/bug-file?path=${encodeURIComponent(file)}) text`)
  })

  it('leaves other links alone', () => {
    expect(throughTheApp('[doc](https://example.com/a.png)')).toBe('[doc](https://example.com/a.png)')
  })
})

describe('the tickets of a pull request', () => {
  it('come from its title and from the tickets linked to it, without the project ticket itself', () => {
    expect(ticketsOfPr('fix(x): [SHOP-9] totals', ['SHOP-9', 'SHOP-1', 'SHOP-12'], 'SHOP-1')).toEqual(['SHOP-9', 'SHOP-12'])
  })

  it('are none when the pull request names no ticket', () => {
    expect(ticketsOfPr('bump deps', [], null)).toEqual([])
  })
})

describe('PRs in the merge queue', () => {
  it('an open PR waiting in the merge queue shows Merge queue right away', async () => {
    const { withMergeQueue } = await import('./hub')
    const projects = [{ ticket: 'ANCR-1', prs: [{ repo: 'anchor-g/mono', number: 13836, state: 'open', status: 'approved' }, { repo: 'anchor-g/mono', number: 13837, state: 'open', status: 'review' }, { repo: 'anchor-g/mono', number: 13838, state: 'merged', status: 'merged' }] }] as never
    const entries = [
      { owner: 'anchor-g', repo: 'mono', number: 13836, state: 'queued' },
      { owner: 'anchor-g', repo: 'mono', number: 13838, state: 'queued' },
      { owner: 'anchor-g', repo: 'mono', number: 13837, state: 'stopped' },
    ] as never
    const [project] = withMergeQueue(projects, entries) as { prs: { number: number; status: string }[] }[]
    expect(project.prs.map((pr) => [pr.number, pr.status])).toEqual([
      [13836, 'queued'],
      [13837, 'review'],
      [13838, 'merged'],
    ])
  })
})

describe('PRs Claude is working on right now', () => {
  it('an open PR with a running Claude session shows With Claude, whatever it showed before', async () => {
    const { withRunningClaude } = await import('./hub')
    const projects = [{ ticket: 'ANCR-1', prs: [{ repo: 'anchor-g/mono', number: 14028, state: 'open', status: 'ready' }, { repo: 'anchor-g/mono', number: 14029, state: 'open', status: 'approved' }, { repo: 'anchor-g/mono', number: 14030, state: 'merged', status: 'merged' }] }] as never
    const [project] = withRunningClaude(projects, [{ key: 'anchor-g/mono#14028', kind: 'chat' }, { key: 'anchor-g/mono#14030', kind: 'chat' }, { key: 'work:w-1', kind: 'work:fix' }]) as { prs: { number: number; status: string }[] }[]
    expect(project.prs.map((pr) => [pr.number, pr.status])).toEqual([
      [14028, 'claude'],
      [14029, 'approved'],
      [14030, 'merged'],
    ])
  })

  it('an ordering run keeps its own Ordering status', async () => {
    const { withRunningClaude } = await import('./hub')
    const projects = [{ ticket: 'ANCR-1', prs: [{ repo: 'anchor-g/mono', number: 1, state: 'open', status: 'ordering' }] }] as never
    const [project] = withRunningClaude(projects, [{ key: 'anchor-g/mono#1', kind: 'order' }]) as { prs: { status: string }[] }[]
    expect(project.prs[0].status).toBe('ordering')
  })
})
