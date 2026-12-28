import { describe, expect, it } from 'vitest'
import type { HubPr, HubProject, HubTicket, PrStatus } from '../../hub/hub'
import { prRef } from '../../hub/favorites'
import { placedUnder, cutSection, findProjects, firstFound, isOpen, mergedText, needsOf, outsideFound, prSaid, projectWord, prWord, projectOfCurrent, readView, saidOfPrs, sectionOf, sideProject, sideTitle, topProjects, type Tree, treeOf, withInboxProjects } from './sideProjects'

const REPO = 'anchor-g/mono'
const pr = (number: number, over: Partial<HubPr> = {}): HubPr => ({ repo: REPO, number, title: `Part ${number}`, url: '', author: 'alex', state: 'open', draft: false, baseRef: '', headRef: '', headSha: '', additions: 1, deletions: 1, mergedAt: null, tickets: [], parent: null, status: 'ready', detail: '', behindParent: false, hasSession: false, ...over })
const merged = (number: number, over: Partial<HubPr> = {}) => pr(number, { state: 'merged', status: 'merged', ...over })
const ticket = (id: string, title: string, prs: number[] = [], over: Partial<HubTicket> = {}): HubTicket => ({ id, title, state: 'In Progress', stateType: 'started', url: '', prs, assignee: 'alex', ...over })
const project = (id: string, title: string, prs: HubPr[] = [], subs: HubTicket[] = [], over: Partial<HubProject> = {}): HubProject => ({ ticket: id, title, url: '', tickets: [ticket(id, title), ...subs], prs, teamPrs: [], error: null, ...over })
const finished = (id: string, title: string) => ({ ...project(id, title), tickets: [ticket(id, title, [], { stateType: 'completed' })] })
const row = (of: string | null, number: number | null = null, over = {}) => ({ project: of, pr: number === null ? null : { id: '', repo: REPO, number }, tone: 'you' as const, what: 'Ready to review', ...over })
const none = new Map()
const section = (projects: HubProject[], over: { pins?: Parameters<typeof sectionOf>[1]; inbox?: Parameters<typeof needsOf>[0]; viewing?: string | null } = {}) => sectionOf(projects, over.pins ?? [], needsOf(over.inbox ?? null), over.viewing ?? null, 'alex')
const ids = (list: { project: HubProject }[]) => list.map((entry) => entry.project.ticket)
const draw = (tree: Tree) => tree.lines.map((line) => `${'  '.repeat(line.level)}${line.pr ? line.pr.number : line.ticket?.id}`)

describe('what a project needs', () => {
  const projects = [project('A-1', 'Returns', [pr(10)], [ticket('A-2', 'Emails')]), project('A-3', 'Import')]

  it('counts the Inbox rows of the project', () => {
    const needs = needsOf({ blocked: [row('A-1'), row('A-1'), row(null)], fresh: [row('A-3')] })
    expect([...needs]).toEqual([['A-1', { blocked: 2, fresh: 0 }], ['A-3', { blocked: 0, fresh: 1 }]])
  })

  it('a sub-ticket that is tracked too stays under its project, unless that one is finished', () => {
    const child = project('A-3', 'Import')
    expect(topProjects([child, project('A-1', 'Returns', [], [ticket('A-3', 'Import')])]).map((entry) => entry.ticket)).toEqual(['A-1'])
    const over = finished('A-1', 'Returns')
    expect(topProjects([child, { ...over, tickets: [...over.tickets, ticket('A-3', 'Import')] }]).map((entry) => entry.ticket)).toEqual(['A-3', 'A-1'])
  })

  const inboxRow = (id: string, item: string, over = {}) => ({ ...row(id), item, name: 'The part', place: { project: { id, name: 'Resend invoices' }, sub: null }, ...over })

  it('a feature still being planned is a project too', () => {
    const all = withInboxProjects(projects, { blocked: [inboxRow('A-9', 'feature:A-9'), inboxRow('A-1', 'feature:A-1')], fresh: [] })
    expect(all.map((entry) => `${entry.ticket} ${entry.title}`)).toEqual(['A-1 Returns', 'A-3 Import', 'A-9 Resend invoices'])
    expect(all[2].untracked).toBe(false)
  })

  it('a project that blocks you is there too when you do not track it, with its PRs under their sub-tickets', () => {
    const sub = { place: { project: { id: 'A-8', name: 'Void bugs' }, sub: { id: 'A-81', name: 'Keep the old status' } } }
    const inbox = { blocked: [inboxRow('A-8', 'pr:a#70', { ...sub, pr: { id: '', repo: REPO, number: 70 } }), inboxRow('A-8', 'work:w-1')], fresh: [inboxRow('A-8', 'pr:a#70', { ...sub, pr: { id: '', repo: REPO, number: 70 } }), inboxRow('A-7', 'pr:a#71', { pr: { id: '', repo: REPO, number: 71 }, what: 'In review' })] }
    const all = withInboxProjects(projects, inbox)
    const found = sectionOf(all, [], needsOf(inbox), null, 'alex')
    expect(ids(found.blocked)).toEqual(['A-8'])
    expect(found.blocked[0]).toMatchObject({ needs: { blocked: 2, fresh: 1 }, words: 'needs you', project: { title: 'Void bugs' } })
    expect(mergedText(found.blocked[0])).toBe('not tracked')
    expect(draw(treeOf(found.blocked[0].project))).toEqual(['A-81', '70'])
    expect(ids(found.active)).not.toContain('A-7')
    expect(ids(findProjects(all, needsOf(inbox), 'A-7').map((entry) => entry.side))).toEqual(['A-7'])
    expect(saidOfPrs(inbox, true).get(`${REPO}#71`)?.words).toBe('In review')
  })

  it('the mark says why', () => {
    expect(sideProject(projects[0], { blocked: 1, fresh: 0 }).words).toBe('needs you')
    expect(sideProject(project('A', 'a', [pr(1, { behindParent: true })]), { blocked: 0, fresh: 2 }).tone).toBe('stopped')
    expect(sideProject(project('A', 'a', [merged(1), merged(2)])).words).toBe('all pull requests merged')
    expect(sideProject(finished('A', 'a')).words).toBe('finished')
  })

  it('a coloured mark has a short word, unless the count beside it says it already', () => {
    expect(projectWord(sideProject(projects[0], { blocked: 1, fresh: 0 }))).toBe('')
    expect(projectWord(sideProject(project('A', 'a', [pr(1)]), { blocked: 0, fresh: 2 }))).toBe('new')
    expect(projectWord(sideProject(project('A', 'a', [pr(1, { behindParent: true })])))).toBe('update')
    expect(projectWord(sideProject(finished('A', 'a')))).toBe('done')
    expect(prWord(pr(1, { behindParent: true }), none)).toBe('needs an update')
    expect(prWord(pr(1, { status: 'waiting' }), none)).toBe('')
    const queued = pr(10, { status: 'queued' })
    expect(prWord(queued, none)).toBe('merging')
    expect(prWord(queued, saidOfPrs({ blocked: [row('A-1', 10, { tone: 'stopped', what: 'Merge stopped' })], fresh: [] }))).toBe('stopped')
  })

  it('a closed PR is in no count', () => {
    expect(mergedText(sideProject(project('A', 'a', [merged(1), pr(2), pr(3, { state: 'closed', status: 'closed' })])))).toBe('1/2 merged')
    expect(mergedText(sideProject(project('A', 'a')))).toBe('no PRs yet')
  })

  it('a merge the Inbox calls stopped is not shown as moving', () => {
    const queued = pr(10, { status: 'queued' })
    const said = saidOfPrs({ blocked: [row('A-1', 10, { tone: 'stopped', what: 'Merge stopped' })], fresh: [] })
    expect(prSaid(queued, said)).toEqual({ tone: 'stopped', words: 'Merge stopped' })
    expect(prSaid(queued, none)).toEqual({ tone: 'moving', words: 'In the merge queue' })
    expect(prSaid(merged(10), said).tone).toBe('done')
  })
})

describe('the order of the section', () => {
  const projects = [project('A-1', 'one', [pr(1)]), project('A-2', 'two', [pr(2)], [ticket('A-21', 'sub', [2])]), project('A-3', 'three', [pr(3)]), finished('A-4', 'four'), project('A-5', 'five', [merged(5)]), project('A-6', 'six', [pr(6)])]

  it('pinned, then most blocked, then new things, then the rest; finished ones are hidden', () => {
    const { pinned, blocked, active } = section(projects, { pins: [{ kind: 'ticket', id: 'A-3' }], inbox: { blocked: [row('A-1'), row('A-2'), row('A-2'), row('A-3')], fresh: [row('A-6')] } })
    expect(pinned.map((pin) => pin.key)).toEqual(['ticket:A-3'])
    expect(ids(blocked)).toEqual(['A-2', 'A-1'])
    expect(ids(active)).toEqual(['A-6', 'A-5'])
  })

  it('a finished one shows when it is pinned, open, or blocked on you', () => {
    expect(section(projects, { pins: [{ kind: 'ticket', id: 'A-4' }] }).pinned).toHaveLength(1)
    expect(ids(section(projects, { viewing: 'A-4' }).active)).toContain('A-4')
    expect(ids(section(projects, { inbox: { blocked: [row('A-4')], fresh: [] } }).blocked)).toEqual(['A-4'])
  })

  it('an item you closed or archived leaves Blocked on you and Active, also while you look at it; a pin keeps it', () => {
    const done = new Set(['A-1', 'A-9'])
    const inbox = { blocked: [row('A-1'), row('A-9')], fresh: [row('A-6')] }
    const all = withInboxProjects(projects, { blocked: inbox.blocked.map((entry) => ({ ...entry, item: `feature:${entry.project}`, name: 'x', place: { project: { id: entry.project ?? '', name: entry.project ?? '' }, sub: null } })), fresh: [] })
    const found = sectionOf(all, [{ kind: 'ticket', id: 'A-1' }], needsOf(inbox), 'A-9', 'alex', done)
    expect(ids(found.blocked)).toEqual([])
    expect(ids(found.active)).not.toContain('A-9')
    expect(found.pinned.map((pin) => pin.key)).toEqual(['ticket:A-1'])
    expect(ids(sectionOf(all, [], needsOf(inbox), null, 'alex', done).active)).not.toContain('A-1')
  })

  it('old pins of a PR and of a sub-ticket keep their place and name their project', () => {
    const { pinned, active } = section(projects, { pins: [{ kind: 'pr', ref: `${REPO}#1` }, { kind: 'ticket', id: 'A-1' }, { kind: 'ticket', id: 'A-21' }, { kind: 'ticket', id: 'GONE-1' }] })
    expect(pinned.map((pin) => (pin.kind === 'project' ? 'project' : `${pin.kind} in ${pin.project?.title}`))).toEqual(['pr in one', 'project', 'ticket in two'])
    expect(ids(active)).toContain('A-2')
    expect(ids(active)).not.toContain('A-1')
  })

  it('a pinned PR of somebody else has no project, and wins over the little the Inbox knows of it', () => {
    const theirs = pr(70, { author: 'dana', title: 'Void bugs', status: 'review' })
    const untracked = { ...project('A-8', 'Void', [pr(70)]), untracked: true }
    const { pinned } = sectionOf([...projects, untracked], [{ kind: 'pr', ref: `${REPO}#70` }], new Map(), null, 'alex', new Set(), [theirs])
    expect(pinned).toMatchObject([{ kind: 'pr', project: null, entry: { pr: { title: 'Void bugs', status: 'review' } } }])
  })

  it('the filter finds a pinned PR that is in no project, by number, title, author or a pasted link', () => {
    const theirs = [pr(70, { author: 'dana', title: 'Void bugs' }), pr(71, { author: 'lee' })]
    const found = (query: string) => outsideFound(theirs, query).map((entry) => entry.number)
    expect(['#70', 'void', 'dana void', `https://github.com/${REPO}/pull/71`, 'nothing'].map(found)).toEqual([[70], [70], [70], [71], []])
  })

  it('a project Linear did not answer for can still be pinned', () => {
    expect(section([{ ...projects[0], tickets: [] }], { pins: [{ kind: 'ticket', id: 'A-1' }] }).pinned[0].kind).toBe('project')
  })

  it('shows 12, says how many there are, and keeps the open one', () => {
    const many = Array.from({ length: 40 }, (_, at) => project(`B-${at}`, `p${at}`, [pr(at + 1)]))
    const cut = cutSection(section(many, { pins: [{ kind: 'ticket', id: 'B-39' }] }), 'B-30')
    expect(cut.pinned.length + cut.active.length).toBe(13)
    expect(ids(cut.active).at(-1)).toBe('B-30')
    expect(cut).toMatchObject({ count: 40, hidden: 27 })
    expect(cutSection(section(many.slice(0, 12)), null).hidden).toBe(0)
  })

  it('finds the open project of a project, a sub-ticket or a PR', () => {
    expect(projectOfCurrent(projects, { project: 'A-21', pr: null })).toBe('A-2')
    expect(projectOfCurrent(projects, { project: null, pr: 'Anchor-G/mono#3' })).toBe('A-3')
    expect(projectOfCurrent(projects, { project: null, pr: null })).toBe(null)
  })
})

describe('the tree', () => {
  it('a PR sits under the one it is built on, and the lines go on only where a sibling follows', () => {
    const { lines } = treeOf(project('A', 'a', [pr(5, { parent: 4 }), pr(4, { parent: 3 }), pr(3), pr(6, { parent: 3 }), pr(7, { parent: 6 })]))
    expect(lines.map(({ pr: one, level, rails, elbow, stem }) => [one?.number, level, rails, elbow, stem])).toEqual([
      [3, 0, [], null, true],
      [4, 1, [1], 1, true],
      [5, 2, [1], 2, false],
      [6, 1, [], 1, true],
      [7, 2, [], 2, false],
    ])
  })

  it('names the sub-ticket where it changes, without breaking the stack', () => {
    const tree = treeOf(project('A-1', 'a', [pr(1), pr(2, { parent: 1 }), pr(3, { parent: 2 }), pr(4, { parent: 3 })], [ticket('A-2', 'Emails', [2, 3])]))
    expect(draw(tree)).toEqual(['1', '  A-2', '  2', '    3', '      A-1', '      4'])
  })

  it('separate stacks of one sub-ticket stand together, the project itself first', () => {
    expect(draw(treeOf(project('A-1', 'a', [pr(1), pr(2), pr(3), pr(4)], [ticket('A-2', 'x', [1, 3]), ticket('A-3', 'y', [2])])))).toEqual(['4', 'A-2', '1', '3', 'A-3', '2'])
  })

  it('folds merged PRs, and what was built on them hangs under the nearest one shown', () => {
    const big = project('A', 'a', [...Array.from({ length: 46 }, (_, at) => merged(at + 1, { parent: at === 0 ? null : at })), pr(47, { parent: 46 }), pr(48, { parent: 47 })])
    const folded = treeOf(big)
    expect(folded.merged).toBe(46)
    expect(draw(folded)).toEqual(['47', '  48'])
    expect(treeOf(big, { unfolded: true }).lines).toHaveLength(48)
  })

  it('keeps the open PR in sight when it is merged or closed; other closed ones stay out', () => {
    const prs = [merged(1), merged(2), merged(3), pr(4, { state: 'closed', status: 'closed' }), pr(5, { state: 'closed', status: 'closed' })]
    expect(draw(treeOf(project('A', 'a', prs), { current: `${REPO}#2` }))).toEqual(['2'])
    expect(draw(treeOf(project('A', 'a', prs), { current: `${REPO}#4` }))).toEqual(['4'])
  })

  it('loses no PR when two repositories share a number or parents go in a circle', () => {
    expect(draw(treeOf(project('A', 'a', [pr(1), pr(2, { repo: 'anchor-g/web', parent: 1 })])))).toEqual(['1', '2'])
    expect(treeOf(project('A', 'a', [pr(1, { parent: 2 }), pr(2, { parent: 1 })])).lines).toHaveLength(2)
  })
})

describe('the filter', () => {
  const projects = [
    project('A-1', 'Return an invoice', [pr(14737, { title: 'S3 Ad-hoc return flow' }), pr(14738, { title: 'S4 The button', parent: 14737 })], [ticket('A-2', 'Emails'), ticket('A-5', 'Late fees', [14738])]),
    project('B-1', 'Import', [pr(200, { title: 'Return codes' })]),
    finished('C-1', 'Client notes'),
  ]
  const find = (query: string) => findProjects(projects, none, query).map(({ side, only, opens }) => [side.project.ticket, only ? [...only.prs].map((ref) => ref.split('#')[1]).join() : 'all', opens])

  it('finds a project by its name or id and opens it when it is the only one', () => {
    expect(find('b-1')).toEqual([['B-1', 'all', true]])
    expect(find('import')).toEqual([['B-1', 'all', true]])
  })

  it('finds a PR by number, #number, title or link, and opens its project on it', () => {
    for (const query of ['14738', '#14738', 'the button', 'https://github.com/anchor-g/mono/pull/14738']) expect(find(query)).toEqual([['A-1', '14738', true]])
  })

  it('finds a sub-ticket, with its PRs or without any', () => {
    expect(find('late fees')).toEqual([['A-1', '14738', true]])
    const [emails] = findProjects(projects, none, 'emails')
    expect(draw(treeOf(projects[0], { only: emails.only }))).toEqual(['A-2'])
  })

  it('a project whose name matches comes before one with only a PR that matches', () => {
    expect(find('return')).toEqual([['A-1', '14737', true], ['B-1', '200', true]])
  })

  it('searches finished projects too, and finds nothing for nonsense', () => {
    expect(find('notes')).toEqual([['C-1', 'all', true]])
    expect(find('zzz')).toEqual([])
  })

  it('does not open hundreds of rows for one letter', () => {
    const many = Array.from({ length: 40 }, (_, at) => project(`D-${at}`, 'x', Array.from({ length: 48 }, (_one, n) => pr(at * 100 + n, { title: n % 2 ? 'alpha' : 'beta' }))))
    expect(findProjects(many, none, 'alpha').filter((entry) => entry.opens).length).toBeLessThanOrEqual(3)
  })

  it('Enter opens the one PR found, else the first project', () => {
    expect(firstFound(findProjects(projects, none, '14738'))).toEqual({ pr: prRef(projects[0].prs[1]) })
    expect(firstFound(findProjects(projects, none, 'return'))).toMatchObject({ project: { ticket: 'A-1' } })
    expect(firstFound([])).toBe(null)
  })
})

describe('what is saved', () => {
  it('reads what was open when the sidebar had only pinned items', () => {
    expect(readView(null, '["ticket:A-1"]')).toEqual({ open: { 'ticket:A-1': true }, unfolded: [], all: false })
  })
  it('reads its own shape and survives a broken one', () => {
    expect(readView('{"open":{"ticket:A-1":false,"x":3},"unfolded":["ticket:A-1",1],"all":true}', '["ticket:A-1"]')).toEqual({ open: { 'ticket:A-1': false }, unfolded: ['ticket:A-1'], all: true })
    expect(readView('{', null)).toEqual({ open: {}, unfolded: [], all: false })
  })
  it('the project of the open page is open until you close it', () => {
    const view = readView(null, null)
    expect(isOpen(view, 'ticket:A-1', 'A-1')).toBe(true)
    expect(isOpen({ ...view, open: { 'ticket:A-1': false } }, 'ticket:A-1', 'A-1')).toBe(false)
    expect(isOpen(view, 'ticket:A-1', null)).toBe(false)
  })
})

it('a PR title keeps its slice and drops the commit type and the ticket', () => {
  expect(sideTitle('feat(go): [ANCR-5737] S3 — clear the bank')).toBe('S3 — clear the bank')
  expect(sideTitle('S4 Return emails [ANCR-5737]')).toBe('S4 Return emails')
})

describe('work you put under a project', () => {
  const row = (over: Partial<{ id: string; title: string; ticket: string | null; project: string | null; workId: string | null; group: string }>) => ({ id: 'bug:alert:C1:1.2', title: 'Import column', ticket: null, project: 'ANCR-8052', workId: 'w-1', group: 'active', ...over })
  it('is listed in the drawer of its project while it is open', () => {
    const placed = placedUnder([row({}), row({ id: 'work:w-2', workId: 'w-2', group: 'archived' }), row({ id: 'bug:ANCR-9', ticket: 'ANCR-9' }), row({ id: 'task:imp:ANCR-8052:I-1', workId: null }), row({ id: 'work:w-3', workId: 'w-3', project: 'ANCR-1' })])
    expect([...placed]).toEqual([
      ['ANCR-8052', [{ id: 'bug:alert:C1:1.2', title: 'Import column' }]],
      ['ANCR-1', [{ id: 'work:w-3', title: 'Import column' }]],
    ])
  })
})
