// The data set "scale": 40 projects as they look after months of work. Usage: node sandbox/scale.mjs <sandbox folder>
// Every name, ticket and PR is fictional. The same seed gives the same world; only the times move with the clock.
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { registerHooks } from 'node:module'
import path from 'node:path'
import { DAY, HOUR, machineClones, MIN, newSandbox, REPO, sha } from './parts.mjs'
import { changeOf, fixOf, KIND_COUNT, largeChange, plural } from './scale/code.mjs'
import { ALERTS, ARCHIVED, BUGS, FINISHED, IDEAS, NEW_TICKETS, PEOPLE, PROJECTS, TASKS } from './scale/names.mjs'

// The rules of the app live in src, where an import may leave out ".ts".
registerHooks({ resolve: (name, context, next) => next(/^\.\.?\//.test(name) && context.parentURL?.includes('/src/') && !/\.\w+$/.test(name) ? `${name}.ts` : name, context) })
const { parsePatch } = await import('../src/lib/diff.ts')
const { candidatesOf, planOf } = await import('../src/factory/autopilotWork.ts')
const { reconcileProposals } = await import('../src/factory/proposals.ts')
const { levelsOfToday, newLevels, START_LIMITS } = await import('../src/factory/autopilot.ts')

const { root, now, ago, uuid, data, save } = newSandbox(process.argv[2])

/* ---------- chance, the same every time ---------- */
let state = 20261214
const random = () => {
  state = (state + 0x6d2b79f5) | 0
  let mixed = Math.imul(state ^ (state >>> 15), 1 | state)
  mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed
  return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296
}
const between = (from, to) => from + Math.floor(random() * (to - from + 1))
const spread = (from, to) => from + random() * (to - from)
const chance = (share) => random() < share
const pick = (list) => list[Math.floor(random() * list.length)]
const shuffled = (list) => list.map((value) => [random(), value]).sort((left, right) => left[0] - right[0]).map(([, value]) => value)
const take = (list, count) => shuffled(list).slice(0, count)
const inTurn = (list) => {
  let at = -1
  return () => list[(at += 1) % list.length]
}
const weighted = (shares) => {
  let left = random() * Object.values(shares).reduce((sum, share) => sum + share, 0)
  return Object.keys(shares).find((name) => (left -= shares[name]) <= 0) ?? Object.keys(shares)[0]
}

const ME = 'Alex Reviewer'
const FULLSTACK = 'Omer Fullstack'
const TEAM_LOGINS = ['dana-dev', 'noa-backend', 'omer-fs', 'sam-platform']
const url = (number) => `https://github.com/${REPO}/pull/${number}`
const slack = (channel, age) => `https://sandbox.slack.com/archives/${channel}/p${Math.floor((now - age) / 1000)}${String(between(100000, 999999))}`

/* ---------- projects, their sub-tickets and their stacks ---------- */
const tickets = []
const prs = []
let ticketNumber = 5200
const nextTicket = () => `ANCR-${(ticketNumber += between(1, 9))}`

const SUB_TICKETS = [
  ['backend', (part) => `${plural(part)[0].toUpperCase()}${plural(part).slice(1)}: data and rules`],
  ['frontend', (part) => `Vendors can see and add ${plural(part)}`],
  ['later', (part) => `${part[0].toUpperCase()}${part.slice(1)}: emails, limits and old data`],
]

const makeSubs = (project, parent, count, age) => {
  const wanted = SUB_TICKETS.flatMap(([lane, title]) => project[5].map((part) => ({ lane, part, title: title(part) })))
  const extra = ['Release notes and help center article', 'Open the flag for the first ten vendors', 'Remove the old code and its flag', 'Numbers for the first month']
  const all = [...wanted, ...extra.map((title) => ({ lane: 'other', part: null, title }))].slice(0, count)
  return all.map((sub) => {
    const ticket = { id: nextTicket(), title: sub.title, state: 'Todo', parent: parent.id, createdAt: ago(age - spread(0, 4 * DAY)), assignee: sub.lane === 'frontend' && chance(0.4) ? FULLSTACK : ME, creator: 'Pat Product' }
    tickets.push(ticket)
    return { ...sub, ticket }
  })
}

// Every pull request stands on an earlier one; a few start a line of their own.
const treeOf = (count, deepest) => {
  const depth = []
  return Array.from({ length: count }, (_, at) => {
    const free = [...depth.keys()].filter((other) => depth[other] < deepest)
    const parent = at === 0 || free.length === 0 || (count > 6 && chance(0.08)) ? null : chance(0.62) ? free.at(-1) : free[Math.max(0, free.length - between(1, 6))]
    depth.push(parent === null ? 1 : depth[parent] + 1)
    return parent
  })
}

const UNLOCKED = { approved: 46, ready: 22, changed: 5, review: 8, asks: 6, replies: 5, queued: 2, stopped: 4 }
const LOCKED = { waiting: 88, review: 3, asks: 2, replies: 2, approved: 5 }

const makeProject = (definition, at, kind) => {
  const [title, , , , size, parts] = definition
  const open = kind === 'open'
  const age = open ? spread(size > 20 ? 60 : 12, size > 20 ? 130 : 80) * DAY : spread(70, 200) * DAY
  const ticket = { id: nextTicket(), title, state: open ? (size === 1 ? 'In Review' : 'In Progress') : 'Done', assignee: ME, creator: 'Pat Product', createdAt: ago(age), description: `${title}.\n\nThe parts: ${parts.map(plural).join(', ')}.`, ...(open ? {} : { completedAt: ago(age / 3) }) }
  tickets.push(ticket)
  const subCount = open ? between(5, 15) : between(5, 8)
  const bugCount = open ? Math.min(subCount - 4, between(0, 3)) : 0
  const subs = makeSubs(definition, ticket, subCount - bugCount, age * 0.95)
  const merged = open ? Math.floor(size * (size > 30 ? 0.55 : size > 12 ? 0.5 : size > 4 ? spread(0.2, 0.7) : 0)) : size
  const hasSlices = open && size >= 10 && at % 3 === 0
  const perPart = Math.ceil(size / parts.length)
  const kinds = parts.map(() => [...Array(KIND_COUNT).keys()].map((value) => [value < 4 ? random() / 3 : random(), value]).sort((left, right) => left[0] - right[0]).slice(0, perPart).map(([, value]) => value).sort((left, right) => left - right))
  const parents = treeOf(size, size > 20 ? 9 : size > 8 ? 6 : 4)
  const states = []
  const newest = open ? spread(0.2, 4) * DAY : age / 3
  const made = parents.map((parent, position) => {
    const part = Math.floor(position / perPart)
    const isLarge = open && ((size === 48 && position === 30) || (size === 24 && position === 12) || (size === 17 && position === 9))
    const change = isLarge ? largeChange(definition, size === 48 ? parts : parts.slice(0, 2)) : changeOf(definition, parts[part], kinds[part][position % perPart], position + 1)
    const owner = subs.find((sub) => sub.part === parts[part] && sub.lane === (change.lane === 'frontend' ? 'frontend' : 'backend')) ?? subs.find((sub) => sub.part === parts[part])
    const createdAge = newest + ((size - position) / size) * (age * 0.8 - newest) + spread(0, HOUR * 5)
    const isMerged = position < merged
    const unlocked = parent === null || states[parent] === 'merged' || states[parent] === 'approved' || states[parent] === 'queued'
    const status = isMerged ? 'merged' : isLarge ? 'asks' : weighted(unlocked ? UNLOCKED : LOCKED)
    states.push(status)
    const id = owner && chance(0.93) ? owner.ticket.id : ticket.id
    const mergedAge = isMerged ? Math.max(createdAge - spread(1, 6) * DAY, newest + (merged - position) * 2 * HOUR) : null
    return { part: parts[part], definition, project: ticket.id, ticket: id, position, parent, status, change, age: createdAge, mergedAge, title: `${hasSlices ? `S${position + 1} ` : ''}${change.title}`, isLarge }
  })
  for (const pr of made) pr.parent = pr.parent === null ? null : made[pr.parent]
  prs.push(...made)
  return { definition, at, kind, ticket, subs, prs: made, bugCount, hasSlices, age, bugs: [], machine: ['dev-vm', 'homebox', 'dev-vm', 'anchor-mac'][at % 4] }
}
const projects = PROJECTS.map((definition, at) => makeProject(definition, at, 'open'))
const finished = FINISHED.map((definition, at) => makeProject(definition, at, 'finished'))
const archived = ARCHIVED.map((definition, at) => makeProject(definition, at, 'archived'))

/* ---------- bugs: each stands somewhere between new and done ---------- */
const STAGES = ['new', 'fix-open', 'investigated', 'unsure', 'check-failed', 'new', 'check-passed', 'handed', 'done', 'fix-open', 'investigated', 'rolling-out', 'failed']
const nextStage = inTurn(STAGES)
const nextBug = inTurn(BUGS)
const nextFailure = inTurn(['The test vendor could not sign in on demo: 503 from the sign-in service', 'Claude on dev-vm exited with code 255 before finishing: client_loop: send disconnect: Broken pipe', 'No answer after 45 minutes, so the run was stopped'])
const jobs = []
const rollouts = []
const job = (project, kind, subject, input, age, over = {}) => {
  const entry = { id: uuid(`job-${project}-${kind}-${subject}-${jobs.length}`), ticket: project, kind, subject, input, state: 'done', by: 'app', createdAt: ago(age), startedAt: ago(age - MIN), finishedAt: ago(Math.max(MIN, age - spread(4, 40) * MIN)), result: null, answer: '', seen: false, ...over }
  jobs.push(entry)
  return entry
}
for (const project of projects)
  for (let at = 0; at < project.bugCount; at += 1) {
    const [title, description, area, cause] = nextBug()
    const stage = nextStage()
    const age = spread(0.2, stage === 'new' ? 2 : 9) * DAY
    const STATE = { new: 'Todo', failed: 'Todo', investigated: 'Todo', unsure: 'Triage', 'fix-open': 'In Progress', 'rolling-out': 'In Review', 'check-failed': 'In Review', 'check-passed': 'In Review', handed: 'In Progress', done: 'Done' }
    const ticket = { id: nextTicket(), title, description, state: STATE[stage] === 'Triage' ? 'Backlog' : STATE[stage], parent: project.ticket.id, labels: ['Bug'], creator: pick(['Quinn Tester', 'Riley Support']), assignee: stage === 'handed' ? FULLSTACK : stage === 'new' ? undefined : ME, createdAt: ago(age) }
    tickets.push(ticket)
    const bug = { ticket, stage, area, cause, age, prs: [] }
    project.bugs.push(bug)
    const say = (over) => ({ area, sure: true, summary: cause, example: `Today: ${description} Expected: the right value the first time.`, media: [], ...over })
    const id = ticket.id
    if (stage === 'failed') job(project.ticket.id, 'investigate', id, { bug: id }, age * 0.8, { state: 'failed', answer: nextFailure() })
    if (stage === 'new' || stage === 'failed') continue
    const unsure = stage === 'unsure' || area === 'unclear'
    job(project.ticket.id, 'investigate', id, { bug: id }, age * 0.8, { seen: !unsure, result: unsure ? say({ sure: false, causes: [{ cause, evidence: 'It happens only right after a deploy.' }, { cause: 'An old browser tab sends the request twice.', evidence: 'Two requests 80 ms apart in the log.' }], next: 'Repeat it with one tab open and the log of the API beside it.' }) : say({}) })
    if (stage === 'unsure' || stage === 'investigated') continue
    if (stage === 'handed') {
      job(project.ticket.id, 'handover', id, { bug: id, summary: cause }, age * 0.6, { seen: true, by: 'you', result: { done: true, detail: `Assigned ${id} to ${FULLSTACK} and sent a message` } })
      continue
    }
    const isMerged = stage !== 'fix-open'
    const files = fixOf(project.definition, [title, description, area, cause])
    const fix = { part: null, definition: project.definition, project: project.ticket.id, ticket: id, position: 99, parent: null, status: isMerged ? 'merged' : 'fix', change: { files, steps: files.map((file) => ({ path: file.path, name: file.path.split('/').at(-1), why: cause, tag: file.path.includes('_test') ? 'mechanical' : 'logic' })) }, age: age * 0.6, mergedAge: isMerged ? age * 0.4 : null, title: `fix: ${title[0].toLowerCase()}${title.slice(1)}`, isLarge: false, bug }
    prs.push(fix)
    bug.prs.push(fix)
  }

/* ---------- numbers in the order they were opened, as GitHub gives them ---------- */
const teamPr = (project, title, login, age, over = {}) => {
  const files = changeOf(project.definition, pick(project.definition[5]), between(0, KIND_COUNT - 1), 9).files
  const entry = { definition: project.definition, project: null, ticket: null, parent: null, status: 'team', change: { files, steps: [] }, age, mergedAge: null, title, isLarge: false, author: login, ...over }
  prs.push(entry)
  return entry
}
for (const [title, login] of [['Vendor export columns', 'dana-dev'], ['Use the shared date picker in the payment run form', 'dana-dev'], ['Retry the screening call twice before giving up', 'noa-backend'], ['Ledger: read balances from the replica', 'noa-backend'], ['Design tokens for the new client portal', 'omer-fs'], ['Move the invoice jobs to the new scheduler', 'sam-platform'], ['Faster docker builds for the billing services', 'sam-platform']]) teamPr(pick(projects), title, login, spread(0.2, 5) * DAY, { reviewers: ['alex'] })
for (const project of projects) for (const sub of project.subs.filter((entry) => entry.ticket.assignee === FULLSTACK).slice(0, 2)) teamPr(project, `${sub.title} (screens)`, 'omer-fs', spread(1, 20) * DAY, { ticket: sub.ticket.id, ...(chance(0.5) ? { mergedAge: spread(0.5, 6) * DAY } : {}) })
for (const title of ['Small cleanup of the date helper', 'Docs: how the payment run worker starts', 'Use the new money type in the tests of the ledger']) prs.push({ ...teamPr(pick(projects), title, undefined, spread(1, 9) * DAY), status: 'loose' })
const drop = new Set(prs.filter((pr) => pr.status === 'team' && !pr.author))
const all = prs.filter((pr) => !drop.has(pr)).sort((left, right) => right.age - left.age)
let number = 13100
for (const pr of all) {
  number += between(1, 4)
  pr.number = number
  pr.head = `${(pr.ticket ?? 'misc').toLowerCase()}-${pr.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').split('-').slice(0, 5).join('-')}-${number}`
}
const isOpen = (pr) => pr.mergedAge === null
const world = all.map((pr) => {
  const parentGone = pr.parent && !isOpen(pr.parent)
  const red = pr.status === 'ready' && chance(0.07)
  return {
    repo: REPO, number: pr.number, title: `${pr.title}${pr.ticket ? ` [${pr.ticket}]` : ''}`, body: pr.change.steps[0]?.why ?? 'See the ticket.', state: isOpen(pr) ? 'OPEN' : 'MERGED', base: pr.parent && !parentGone ? pr.parent.head : 'master', head: pr.head, sha: sha(`${REPO}#${pr.number}`),
    ...(parentGone ? { movedOffRef: pr.parent.head } : {}), ...(pr.author ? { author: pr.author } : {}), ...(pr.reviewers ? { reviewers: pr.reviewers } : {}),
    createdAt: ago(pr.age), updatedAt: ago(pr.mergedAge ?? Math.min(pr.age, spread(0.05, 6) * DAY)), mergedAt: isOpen(pr) ? null : ago(pr.mergedAge), files: pr.change.files,
    checks: !isOpen(pr) ? 'SUCCESS' : red ? 'FAILURE' : chance(0.1) ? 'PENDING' : 'SUCCESS',
    ...(pr.status === 'waiting' && chance(0.15) ? { draft: true } : {}), ...(pr.status === 'fix' ? { draft: true } : {}), ...(isOpen(pr) && pr.parent && !parentGone && chance(0.08) ? { behindParent: true } : {}),
    ...(pr.status === 'stopped' ? { mergeable: 'CONFLICTING', mergeState: 'DIRTY' } : {}),
  }
})
const worldOf = new Map(world.map((entry) => [entry.number, entry]))
const mine = all.filter((pr) => pr.project && isOpen(pr) && pr.status !== 'fix')

const SAID = ['Can we keep the old name of the field for one release? The mobile app still reads it.', 'Tried it on demo with my test vendor, looks good.', 'Does this also cover vendors without a bank account?', 'The empty state needs the new illustration, I can add it after you merge.', 'Heads up: support has a script that writes to this table.', 'Why 90 days and not 60 as in the terms?', 'Nice, this removes a lot of code on our side.', 'The label should say "Payee", legal asked for it.']
const nextSaid = inTurn(SAID)
for (const [at, pr] of take(mine, 10).entries()) worldOf.get(pr.number).comments = [{ id: 9000 + at, author: pick(TEAM_LOGINS), body: nextSaid(), at: ago(spread(0.1, 5) * DAY) }]
for (const [at, pr] of take(mine.filter((entry) => entry.status === 'approved'), 4).entries()) worldOf.get(pr.number).reviews = [{ id: 9100 + at, author: pick(TEAM_LOGINS), state: 'CHANGES_REQUESTED', body: pick(['This needs the index we talked about, the table has 40 million rows.', 'Please keep the old event until the partner team moved.', 'The amount must come from the ledger and not from the request.']), at: ago((at + 1) * HOUR) }]

// What somebody wrote on moved to the top, as on GitHub.
for (const entry of world) for (const word of [...(entry.comments ?? []), ...(entry.reviews ?? [])]) if (word.at > entry.updatedAt) entry.updatedAt = word.at

/* ---------- the state of the tickets follows from their pull requests ---------- */
const ticketOf = new Map(tickets.map((ticket) => [ticket.id, ticket]))
for (const pr of all) if (pr.ticket) (ticketOf.get(pr.ticket).prs ??= []).push(`${REPO}#${pr.number}`)
for (const { subs, kind } of [...projects, ...finished, ...archived])
  for (const { ticket, lane } of subs) {
    const own = all.filter((pr) => pr.ticket === ticket.id)
    ticket.state = kind !== 'open' ? 'Done' : own.length === 0 ? (lane === 'later' || lane === 'other' ? 'Backlog' : pick(['Todo', 'Todo', 'Backlog'])) : own.every((pr) => !isOpen(pr)) ? pick(['Done', 'Done', 'Ready for QA']) : own.some((pr) => pr.status === 'ready' || pr.status === 'approved') ? 'In Review' : 'In Progress'
    const lastMerge = own.length > 0 ? Math.min(...own.map((pr) => pr.mergedAge ?? Infinity)) : spread(1, 40) * DAY
    if (ticket.state === 'Done') ticket.completedAt = ago(Math.max(10 * MIN, lastMerge - spread(1, 20) * HOUR))
  }
const waitingTickets = NEW_TICKETS.map(([title, stage], at) => {
  const ticket = { id: `ANCR-${9300 + at * 7}`, title, state: 'Todo', assignee: ME, creator: 'Pat Product', createdAt: ago(spread(1, 9) * DAY), description: `${title}. Asked by three vendors this month.` }
  tickets.push(ticket)
  return { ticket, stage }
})
for (const title of ['Show the exchange rate on the receipt', 'Rename "Payee" in the tax forms', 'Keyboard shortcuts in the payment run', 'Let support resend an invite']) tickets.push({ id: nextTicket(), title, state: pick(['Todo', 'Backlog']), assignee: ME, creator: 'Pat Product', createdAt: ago(spread(5, 50) * DAY) })

for (const ticket of tickets) ticket.updatedAt = ticket.completedAt ?? ago(random() * Math.min(20 * DAY, now - Date.parse(ticket.createdAt)))

/* ---------- what happened to each bug after its fix ---------- */
for (const project of projects)
  for (const { ticket, stage, cause, age, prs: fixes } of project.bugs) {
    const [fix] = fixes
    if (!fix) continue
    const id = ticket.id
    job(project.ticket.id, 'fix', id, { bug: id, context: cause }, fix.age + 30 * MIN, { seen: true, by: chance(0.5) ? 'you' : 'app', result: { prUrl: url(fix.number), branch: fix.head, worktree: '', summary: `${cause} The fix adds a test that failed before.`, example: '', tested: 'go test ./...', media: [] } })
    if (isOpen(fix)) continue
    const rolling = stage === 'rolling-out'
    rollouts.push({ id: `ro-${fix.number}`, ticket: project.ticket.id, repo: REPO, number: fix.number, title: fix.title, bugTickets: [id], mergeSha: sha(`merge-${fix.number}`), mergedAt: ago(fix.mergedAge), state: rolling ? 'waiting' : 'on-demo', note: rolling ? '2 of 5 services are on the new version' : 'on demo', checks: 2, blockedChecks: 0, lastCheckAt: ago(20 * MIN), nextCheckAt: ago(-10 * MIN), dismissed: false })
    if (rolling) continue
    const fixed = stage !== 'check-failed'
    job(project.ticket.id, 'verify', `#${fix.number}`, { bugs: id, pr: String(fix.number), sha: sha(`merge-${fix.number}`) }, Math.max(HOUR, age * 0.3), {
      seen: stage === 'done',
      result: { fixed, rolledOut: true, detail: fixed ? 'Repeated the steps of the ticket twice on demo: the value is right, also after a reload.' : `Repeated the steps of the ticket on demo: ${ticket.description}`, cases: [{ id: 'TC-001', title: 'The steps of the ticket', passed: fixed, note: fixed ? '' : 'Still the old value' }, { id: 'TC-002', title: 'The same with a second vendor', passed: true, note: '' }], ...(fixed ? { canMove: [{ ticket: id, to: 'Ready for QA' }], ...(stage === 'done' ? { moved: [`${id} -> Ready for QA`], commentedOn: [id] } : {}) } : {}) },
    })
  }

/* ---------- other jobs: dev tests, checks in production, reports ---------- */
const devBug = ([title, summary, area, why], sure) => ({ title, summary, area: area === 'unclear' ? 'backend' : area, sure, steps: [{ text: 'Sign in as the test vendor', media: '' }, { text: summary.split(':')[0], media: '' }], today: '', expected: 'The right value the first time', actual: summary, why, dev: '', media: [] })
for (const [at, project] of take(projects.filter((entry) => entry.prs.length >= 5), 6).entries()) {
  const bugs = [nextBug(), nextBug(), nextBug()].slice(0, between(1, 3)).map((bug, position) => devBug(bug, position < 2))
  job(project.ticket.id, 'devtest', 'the project', {}, spread(0.3, 3) * DAY, { by: 'you', seen: at % 2 === 0, result: { branch: `devtest/${project.ticket.id}`, runUrl: '', video: '', passed: between(12, 40), failed: bugs.length, cases: project.definition[5].flatMap((part, index) => [{ id: `TC-${String(index * 2 + 1).padStart(3, '0')}`, title: `Add a ${part} and find it in the list`, passed: true, note: '' }, { id: `TC-${String(index * 2 + 2).padStart(3, '0')}`, title: `A ${part} with a zero amount`, passed: index > 0, note: index > 0 ? '' : bugs[0].summary }]), bugs, questions: chance(0.5) ? [`Who may change a ${project.definition[5][0]} after it was sent?`] : [], setup: 'One vendor with two clients and a connected bank account' } })
}
for (const [at, project] of take(projects, 5).entries()) job(project.ticket.id, 'monitor', 'production', {}, spread(0.2, 2) * DAY, { result: { released: true, verdict: at < 2 ? 'needs you' : 'healthy', summary: `${between(40, 900)} vendors used it this week, ${between(0, 12)} errors.`, needs: [at < 2 ? `${between(3, 30)} vendors got an error at the last step, all with a second bank account` : 'The old flag can be deleted'] } })
for (const project of take(projects, 5)) job(project.ticket.id, 'done-report', 'the project', {}, spread(0.2, 4) * DAY, { by: 'you', result: { ticketState: 'In Progress', openBugs: project.bugs.slice(0, 2).map(({ ticket }) => ({ id: ticket.id, title: ticket.title, state: ticket.state })), openRequests: [{ text: 'A shorter label on the button', link: '' }] } })
for (const project of take(projects, 3)) job(project.ticket.id, 'replies', 'product', {}, spread(0.1, 1) * DAY, { by: 'you', result: { threads: [{ link: slack('C1', DAY), status: 'question', text: `Pat asks if a ${project.definition[5][0]} can be changed by the client too` }] } })
for (const project of take(projects, 4)) job(project.ticket.id, pick(['devtest', 'spec-sync']), 'the project', {}, spread(0.05, 1) * DAY, { state: 'failed', answer: pick(['The demo environment did not answer for 10 minutes', 'Claude on homebox exited with code 137 before finishing: out of memory', 'No test vendor could be made: 503 from demo']) })

const REQUESTS = ['Show the reason next to the amount', 'A button to copy the link', 'Sort by the last change', 'Let admins change it after it was sent', 'A shorter text in the email', 'Remember the last choice', 'Export this list as CSV', 'A warning before it is deleted', 'Show who made the change', 'Same thing on the phone']
const improvements = {}
for (const project of take(projects, 9)) {
  improvements[project.ticket.id] = take(REQUESTS, between(1, 2)).map((title, position) => {
    const researched = position === 1
    const age = spread(0.2, 12) * DAY
    return { id: `I-${position + 1}`, title, detail: `${pick(PEOPLE)} asks for it after the demo of ${project.definition[0].toLowerCase()}.`, link: slack('C1', age), status: 'todo', ignored: position === 2 && chance(0.4), news: position === 0 ? 'new' : null, update: '', firstSeenAt: ago(age), updatedAt: ago(age / 2), research: researched ? 'Worth it: small change, two vendors asked for the same thing. One field in the table and one line on the page.' : null, researchedAt: researched ? ago(age / 2) : null, prUrl: null }
  })
}

/* ---------- reviews ---------- */
const QUESTIONS = ['Should a failed one stay in the list, or only in the log?', 'The old endpoint is still used by the mobile app. Keep both for one release?', 'Two places calculate this total. Move both to the new function, or only this one?', 'The limit of 200 is a guess. Is there a vendor with more?', 'Should the email go to all admins or only to the owner?', 'The test vendor has no bank account. Make a new one, or use a fake bank?', 'The ticket says "state", the design says "status". Which word do you want?', 'This index locks the table for about 4 seconds. Fine at night, or build it without a lock?', 'Rename the column now, or in a pull request of its own?', 'Do we show the amount with or without tax here?']
const REQUESTS_OF_MINE = ['Wrap this error with the id, so the log says which one failed.', 'Name it after what it returns.', 'Add a test for an empty list.', 'Use the money helper here.', 'Drop the argument, nobody uses it.', 'Say why it is refused.', 'This belongs in the billing package.', 'One query instead of a loop, please.', 'The comment says what the code says. Delete it.', 'What happens when the vendor has two accounts?', 'Move the number 200 to a constant with a name.', 'Show the error next to the field.', 'This can be a plain function.', 'Return early here, the else is not needed.']
const DONE = ['Done.', 'Done, with a test.', 'Done: the error now has the id of the vendor.', 'Done, and the same in the two callers.', 'Done. The helper was there already.']
const LEFT = ['Left as is: the billing package cannot import this one without a cycle.', 'Left as is: two callers outside this PR need the old name. I can do it in the next one.', 'Only half: the list is tested, the paging needs a bigger test database.']
const nextQuestion = inTurn(QUESTIONS)

const onMachine = (pr) => projects.find((project) => project.ticket.id === pr.project)?.machine ?? 'dev-vm'
const checkedOut = []
const targetOf = (pr) => {
  const folder = `${root}/home/${onMachine(pr)}/wt/${pr.number}`
  checkedOut.push(pr)
  return { cwd: folder, worktree: folder, sessionId: uuid(`pr-${pr.number}`), started: true }
}
const linesOf = new Map()
const parsed = (pr) => {
  if (!linesOf.has(pr.number)) linesOf.set(pr.number, pr.change.files.map((file) => ({ path: file.path, lines: parsePatch(file.patch).lines })))
  return linesOf.get(pr.number)
}
const keysOf = (pr) => Object.fromEntries(parsed(pr).map(({ path: file, lines }) => [file, lines.map((line) => line.key)]))
const sectionsOf = (pr) => {
  let parent = null
  return pr.change.steps.map(({ path: file, name, why, tag }, at) => {
    const section = { id: `s${at + 1}`, parentId: tag === 'logic' && at > 0 ? parent : null, title: name, calledBy: tag === 'mechanical' ? [] : at === 0 ? ['the server at start'] : [pr.change.steps[at - 1].name], kind: 'code', defines: [], tag, why, changedSinceLastCycle: false, keys: { [file]: keysOf(pr)[file] } }
    if (tag === 'logic') parent ??= section.id
    return section
  })
}
const commentsOf = (pr, count, age) =>
  take(REQUESTS_OF_MINE, count).map((text, at) => {
    const sayable = (file) => file.lines.filter((entry) => entry.kind === 'add' && entry.text.trim().length > 6)
    const file = pick(parsed(pr).filter((candidate) => sayable(candidate).length > 0))
    const line = pick(sayable(file))
    return { id: at + 1, sectionId: `s${pr.change.files.findIndex((entry) => entry.path === file.path) + 1}`, path: file.path, lineKey: line.key, lineLabel: String(line.newNo), excerpt: line.text.trim(), text, createdAt: ago(age + (count - at) * 4 * MIN) }
  })
const review = (pr, over) => data(`anchor-g__mono__${pr.number}.review.json`, { target: null, cycles: [], chat: [], questions: [], nextCommentId: 1, handledRuns: [], revision: 1, ...over })
const cycle = (pr, at, over = {}) => ({ number: at, headSha: worldOf.get(pr.number).sha, startedAt: ago(2 * DAY), sections: sectionsOf(pr), lineKeys: keysOf(pr), comments: [], sentAt: null, finishedAt: null, summary: null, replies: [], ...over })
const approval = (pr, age, same = true) => ({ sha: same ? worldOf.get(pr.number).sha : sha(`before ${pr.number}`), at: ago(age), fingerprint: 'sandbox' })
const viewed = (pr, share) => data(`anchor-g__mono__${pr.number}.json`, Object.fromEntries(parsed(pr).filter(() => chance(share)).map(({ path: file, lines }) => [file, lines.map((line) => line.key)])))

const answered = (pr, asks, age) => {
  const count = pr.isLarge ? 14 : between(2, 6)
  const comments = commentsOf(pr, count, age + HOUR)
  const replies = comments.map(({ id }, at) => (at < asks ? { id, status: 'question', text: nextQuestion() } : chance(0.12) ? { id, status: 'not-done', text: pick(LEFT) } : { id, status: 'done', text: pick(DONE) }))
  const done = replies.filter((reply) => reply.status === 'done').length
  return cycle(pr, 1, { startedAt: ago(age + 5 * HOUR), comments, sentAt: ago(age + 50 * MIN), finishedAt: ago(age), repliesRead: false, replies, summary: `Did ${done} of ${count}${asks > 0 ? `, asked ${asks} question${asks === 1 ? '' : 's'}` : ''}.` })
}
const queue = []
const queued = (pr, over) => queue.push({ key: `${REPO}#${pr.number}`, owner: 'anchor-g', repo: 'mono', number: pr.number, title: worldOf.get(pr.number).title, queuedAt: ago(3 * HOUR), state: 'queued', note: 'checks are running', needsYou: false, checkedAt: ago(MIN), approvedChange: 'sandbox', fixAttempts: 0, fixing: null, ...over })
const STOPPED = [
  ['merging master needs a decision about the fallback of the payment method', "Master now falls back to the default card when a method is missing. This branch throws instead. Keep the throw, or take master's fallback?"],
  ['checks failed and Claude stopped: getting them green needs a decision from you. The contract test of the partner API expects the old field', 'The contract test expects the field "state". This branch renames it to "status". Keep both names, or change the contract?'],
  ['it conflicts with master, still, after Claude merged the base in 3 times', 'Two branches add the same migration number. Which one goes first?'],
]
const nextStop = inTurn(STOPPED)
for (const pr of mine) {
  const age = spread(0.05, 3) * DAY
  if (pr.status === 'approved') {
    review(pr, { approval: approval(pr, age), cycles: chance(0.3) ? [{ ...answered(pr, 0, age + HOUR), repliesRead: true }] : [] })
    viewed(pr, 0.9)
  } else if (pr.status === 'queued' || pr.status === 'stopped') {
    review(pr, { target: pr.status === 'stopped' ? targetOf(pr) : null, approval: approval(pr, age), cycles: [cycle(pr, 1)] })
    const [note, lastFix] = nextStop()
    queued(pr, pr.status === 'stopped' ? { state: 'stopped', note, needsYou: true, queuedAt: ago(age), checkedAt: ago(age / 2), fixAttempts: 2, lastFix } : { note: chance(0.5) ? 'checks are running' : 'waits for the pull request below it', queuedAt: ago(between(10, 200) * MIN) })
  } else if (pr.status === 'changed') review(pr, { target: targetOf(pr), approval: approval(pr, age, false), cycles: [cycle(pr, 1)] })
  else if (pr.status === 'asks') review(pr, { target: targetOf(pr), nextCommentId: 20, cycles: [answered(pr, chance(0.3) ? 2 : 1, age / 2)] })
  else if (pr.status === 'replies') review(pr, { target: targetOf(pr), nextCommentId: 20, cycles: [answered(pr, 0, age / 2)] })
  else if (pr.status === 'review') {
    const ordered = chance(0.8)
    const comments = ordered && chance(0.5) ? commentsOf(pr, between(1, 3), age / 2) : []
    review(pr, { target: targetOf(pr), nextCommentId: 5, cycles: [cycle(pr, 1, { startedAt: ago(age), comments, ...(ordered ? {} : { sections: null, lineKeys: {} }) })], ...(chance(0.06) ? { toolNotes: [{ id: 1, cycle: 1, sectionId: 's1', sectionTitle: pr.change.steps[0].name, step: 1, of: pr.change.steps.length, text: pick(['Let me fold a step by hand', 'The step title is cut on my laptop', 'Show the size of a file before I open it']), createdAt: ago(age / 2) }] } : {}) })
    viewed(pr, 0.5)
  }
}
for (const pr of all.filter((entry) => entry.project && !isOpen(entry) && entry.mergedAge < 35 * DAY)) {
  review(pr, { approval: approval(pr, pr.mergedAge + HOUR), cycles: chance(0.35) ? [{ ...answered(pr, 0, pr.mergedAge + 3 * HOUR), repliesRead: true }] : [] })
  if (pr.mergedAge < 2 * DAY) queued(pr, { state: 'merged', note: 'merged', queuedAt: ago(pr.mergedAge + 2 * HOUR), checkedAt: ago(pr.mergedAge), mergedAt: ago(pr.mergedAge) })
}
const repeated = take(mine.filter((pr) => pr.status === 'approved'), 3)
for (const [at, pr] of repeated.entries()) review(pr, { approval: approval(pr, DAY), nextCommentId: 2, cycles: [cycle(pr, 1, { comments: [{ ...commentsOf(pr, 1, (at + 2) * DAY)[0], text: 'Wrap the error with the vendor id.' }], sentAt: ago((at + 2) * DAY), finishedAt: ago((at + 1.9) * DAY), repliesRead: true, summary: 'Done.', replies: [{ id: 1, status: 'done', text: 'Done.' }] })] })
const RULE = 'Wrap the error with the vendor id'
data('rule-proposals.json', { rules: [{ id: uuid('rule-1'), wish: RULE, times: 3, prs: repeated.map((pr) => `${REPO}#${pr.number}`), at: ago(5 * HOUR), state: 'open' }] })

const ready = mine.filter((pr) => pr.status === 'ready')
data('pre-review.json', {
  at: ago(MIN),
  projects: [],
  prs: Object.fromEntries(ready.filter((pr) => chance(0.5) || worldOf.get(pr.number).checks === 'FAILURE').map((pr) => {
    const { sha: head, checks } = worldOf.get(pr.number)
    const found = chance(0.3) ? [{ path: pr.change.files[0].path, line: 12, text: 'The error of the second call is dropped.' }] : []
    return [`${REPO}#${pr.number}`, { sha: head, project: pr.project, checks: checks === 'FAILURE' ? 'failed' : 'green', state: 'passed', note: found.length > 0 ? 'A fresh Claude session found 1 thing, and it is fixed' : 'A fresh Claude session found nothing', findings: found, tries: 0, fixes: found.length, runs: [ago(2 * HOUR)], startedAt: ago(2 * HOUR), finishedAt: ago(110 * MIN), seenAt: ago(3 * HOUR), model: 'claude-sonnet-5-5' }]
  })),
})

// The last run of a few pull requests ended badly.
const failedPrs = take(mine.filter((pr) => pr.status === 'review' || pr.status === 'ready'), 6)
mkdirSync(path.join(root, 'data', 'runs'), { recursive: true })
for (const [at, pr] of failedPrs.entries()) {
  const key = `${REPO}#${pr.number}`
  const started = spread(0.1, 2) * DAY
  const result = at % 2 === 0 ? 'The app server stopped while Claude was working, so the answer was not received. Run it again: the session keeps what Claude already did.' : pick(['Claude on dev-vm exited with code 255 before finishing: client_loop: send disconnect: Broken pipe', 'The answer had no steps in it, so no order was made'])
  data(`runs/${createHash('sha256').update(key).digest('hex').slice(0, 32)}.json`, { key, pid: 1, host: onMachine(pr), detached: false, run: { id: uuid(`run-${pr.number}`), kind: at % 3 === 0 ? 'review' : 'order', status: 'error', startedAt: ago(started), finishedAt: ago(started - 9 * MIN), sessionId: uuid(`pr-${pr.number}`), result, events: [{ seq: 0, t: 'text', text: 'Reading the diff' }, { seq: 1, t: 'tool', text: `Read ${pr.change.files[0].path}` }, { seq: 2, t: 'error', text: result }], host: onMachine(pr) } })
}
data('updates-stopped.json', Object.fromEntries(take(mine.filter((pr) => pr.parent && isOpen(pr.parent) && pr.status === 'approved'), 3).map((pr) => [`${REPO}#${pr.number}`.toLowerCase(), { repo: REPO, number: pr.number, reason: `${pr.change.files[0].path.split('/').at(-1)} was changed here and in #${pr.parent.number}`, files: [pr.change.files[0].path], excerpt: '<<<<<<< HEAD\n\tkeepOpenFor = 90 * 24 * time.Hour\n=======\n\tkeepOpenFor = 60 * 24 * time.Hour\n>>>>>>> master', waits: mine.filter((other) => other.parent === pr).map((other) => other.number), at: ago(spread(1, 20) * HOUR) }])))

/* ---------- work items ---------- */
const work = []
const item = (kind, title, over) => {
  const id = `w-${sha(`work ${kind} ${title}`).slice(0, 12)}`
  const entry = { id, kind, title, ticket: null, links: [], notes: '', notesAt: null, notesSentAt: null, files: [], machine: pick(['dev-vm', 'homebox', 'anchor-mac']), createdAt: ago(6 * DAY), updatedAt: ago(HOUR), stage: 'understand', sessionId: uuid(id), started: true, teamSessionId: null, teamStarted: false, worktree: null, branch: null, messages: [], step: null, design: [], designReadAt: null, understand: null, specDir: null, questions: [], answers: [], audits: [], slices: [], launch: null, idea: null, ideaDoc: null, planDecisions: { questions: [], answers: [] }, ideaDecisions: { questions: [], answers: [] }, ticketDraft: null, alert: null, fix: null, check: null, replySentAt: null, archived: false, task: null, ...over }
  work.push(entry)
  return entry
}
const finishedStep = (name, age) => ({ name, status: 'done', startedAt: ago(age + 20 * MIN), finishedAt: ago(age), error: null })
const choice = (id, question, options) => ({ id, question, why: 'It changes the data we keep.', options: options.map((label, at) => ({ key: 'ABC'[at], label, detail: '' })), recommended: 'A', evidence: 'services/billing', board: null })
for (const project of projects.filter((entry) => entry.hasSlices)) {
  const slices = project.prs.map((pr, at) => ({ id: `S${at + 1}`, title: pr.change.title, lane: pr.change.lane, dependsOn: pr.parent ? [`S${pr.parent.position + 1}`] : [], tasks: between(2, 8), summary: pr.change.steps[0].why }))
  const extra = project.definition[4] >= 20 ? [] : [{ id: `S${slices.length + 1}`, title: 'Open the flag and delete the old code', lane: 'backend', dependsOn: [`S${slices.length}`], tasks: 3, summary: 'The last step, after a week without errors.' }]
  item('ticket', project.definition[0], { ticket: project.ticket.id, machine: project.machine, stage: 'review', branch: project.prs[0].head, createdAt: ago(project.age), slices: [...slices, ...extra], launch: { mode: 'herdr', parallel: 3, started: slices.map((slice) => slice.id), at: ago(project.age * 0.8), spread: true }, messages: [{ role: 'claude', text: `${slices.length} slices are built. The next ones wait for your review.`, at: ago(HOUR) }] })
}
for (const [at, { ticket, stage }] of waitingTickets.entries()) {
  const age = spread(0.1, 2) * DAY
  item('ticket', ticket.title, {
    ticket: ticket.id, stage, createdAt: ticket.createdAt, updatedAt: ago(age), step: finishedStep({ understand: 'understand', specify: 'specify', clarify: 'clarify', plan: 'plan', split: 'split' }[stage], age),
    understand: { summary: `${ticket.title}: the vendor picks, the app checks, and one email goes out.`, parts: [], edgeCases: [{ when: 'A client has no email', then: 'The invoice is skipped and listed', source: 'ticket' }], unclear: [] },
    ...(stage === 'clarify' ? { questions: [choice('q1', 'What happens to a client that exists already?', ['Skip it', 'Update it', 'Ask for each one']), choice('q2', 'How many rows may one file have?', ['1,000', '10,000'])] } : {}),
    ...(stage === 'plan' && at % 2 === 1 ? { planDecisions: { questions: [choice('p1', 'One payment in the ledger, or one per invoice?', ['One per invoice', 'One payment with lines'])], answers: [] } } : {}),
    ...(stage === 'split' ? { audits: [{ name: 'cross-spec audit', status: 'pass', note: '' }, { name: 'implementation-readiness audit', status: 'needs-you', note: 'Nobody owns the feature flag that hides the choice until release.', from: 'split' }], slices: [['S1', 'Keep the chosen account', []], ['S2', 'Use it in a payout', ['S1']], ['F1', 'The choice in the settings', ['S1']]].map(([id, title, dependsOn]) => ({ id, title, lane: id[0] === 'F' ? 'frontend' : 'backend', dependsOn, tasks: 4, summary: title })) } : {}),
  })
}
const alertAges = ALERTS.map(() => spread(0.05, 6) * DAY)
const alertLinks = ALERTS.map((_, at) => slack(at % 3 === 0 ? 'C3' : 'C2', alertAges[at]))
const alerts = ALERTS.map((title, at) => ({ channel: at % 3 === 0 ? '#rnd-escalations' : '#production', link: alertLinks[at], at: ago(alertAges[at]), title, source: pick(['sentry', 'datadog', 'slack']), handled: at < 9 })).sort((left, right) => right.at.localeCompare(left.at))
for (const [at, title] of ALERTS.slice(0, 9).entries()) {
  const age = alertAges[at]
  const [, , , cause] = nextBug()
  item('alert', title, {
    stage: at < 6 ? 'assess' : 'fix', machine: 'anchor-mac', createdAt: ago(age), updatedAt: ago(age / 2), links: [{ url: alertLinks[at], kind: 'slack', addedAt: ago(age), sentAt: ago(age) }], step: at === 8 ? { ...finishedStep('investigate', age / 2), status: 'error', error: 'the machine did not answer for 10 minutes' } : finishedStep('investigate', age / 2),
    ...(at === 8 ? {} : { alert: { summary: cause, confidence: pick(['sure', 'likely', 'unsure']), timeline: [{ at: ago(age + HOUR), text: 'A deploy of the billing services' }, { at: ago(age), text: 'The first error' }], cause, checked: 'Logs, the code and the last 20 deploys', next: pick(['fix', 'ticket', 'nothing']), reply: 'Found it, a fix is on the way.', slug: `alert-${at}`, why: '', actions: [], evidence: [{ fact: 'The first error came 4 minutes after the deploy', source: 'logs' }], notChecked: '' } }),
    ...(at === 6 ? { fix: { pr: null, verdict: 'failed', summary: 'The test still fails with two accounts' } } : at === 7 ? { fix: { pr: null, verdict: 'partial', summary: 'Half of the vendors are right now' } } : {}),
  })
}
for (const [at, [title, problem]] of IDEAS.entries()) item('idea', title, { stage: at < 5 ? 'explore' : 'decide', createdAt: ago(spread(2, 30) * DAY), updatedAt: ago(spread(0.2, 6) * DAY), idea: { title, problem, keep: ['The page as it is'], change: ['One new section'], open: ['Who sees it?', 'From when?'] }, messages: [{ role: 'me', text: problem, at: ago(3 * DAY) }, { role: 'claude', text: 'Two points are still open: who sees it, and from when.', at: ago(2.9 * DAY) }], ...(at % 3 === 0 ? { step: finishedStep('ask', spread(0.2, 2) * DAY) } : {}), ...(at === 5 ? { ideaDecisions: { questions: [choice('i1', 'For how long can it be undone?', ['10 minutes', 'Until the client opens it'])], answers: [] }, step: finishedStep('idea-decide', DAY) } : {}) })
for (const [at, title] of TASKS.entries()) {
  const plan = ['Find where it is used', 'Change the easy half', 'Run all tests', 'Open the pull request'].map((step, position) => ({ id: `t${position + 1}`, title: step, detail: '', asksFirst: position === 3 }))
  const age = spread(0.1, 4) * DAY
  item('task', title, { stage: at < 3 ? 'plan' : at < 6 ? 'work' : 'review', createdAt: ago(age + 2 * DAY), updatedAt: ago(age), step: finishedStep(at < 3 ? 'task-plan' : 'task-run', age), task: { plan, found: {}, questions: [], approvedAt: at < 3 ? null : ago(age + DAY), reached: {}, report: at < 3 || at === 3 ? null : at === 6 ? { status: 'done', summary: '12 files changed, all tests are green', waitingFor: '', tested: 'go test ./...', logs: '', prUrl: null, ticket: null } : { status: 'waiting', summary: 'Half is done', waitingFor: at === 4 ? 'Two services still use the old name. Change them too?' : 'May I delete the 14 flags that are open since June?', tested: '', logs: '', prUrl: null, ticket: null } } })
}
for (const entry of work) data(`work/${entry.id}.json`, entry)

/* ---------- Autopilot ---------- */
const automation = { projects: {}, rollouts, log: [] }
const autopilot = { paused: null, limits: { ...START_LIMITS, runsPerDay: 80, budgetPerDay: 120 }, onForNew: true, standalone: { on: false, levels: newLevels(), since: null }, projects: {} }
const bugTicket = ({ ticket, prs: fixes }, project) => ({ id: ticket.id, title: ticket.title, state: ticket.state, stateType: { Todo: 'unstarted', Backlog: 'backlog', Done: 'completed' }[ticket.state] ?? 'started', url: `https://linear.app/sandbox/issue/${ticket.id}`, assignee: ticket.assignee ?? null, creator: ticket.creator, createdAt: ticket.createdAt, parent: project.ticket.id, prs: fixes.map((fix) => fix.number), labels: ['Bug'], creatorId: `user-${ticket.creator}` })
let proposals = []
for (const project of [...projects, ...finished]) {
  const on = project.kind === 'open' && project.at % 5 !== 4
  const id = project.ticket.id
  const own = (project.bugs ?? []).map((bug) => bugTicket(bug, project))
  automation.projects[id] = { settings: { fullstack: FULLSTACK, slackChannel: `#${project.definition[1]}`, auto: on }, known: Object.fromEntries(project.bugs.map(({ ticket, stage }) => [ticket.id, { firstSeenAt: ticket.createdAt, seenAt: stage === 'new' ? null : ticket.createdAt }])), bugs: own, lastPollAt: ago(between(2, 14) * MIN), pollError: null, done: project.kind !== 'open', holds: {}, holdsEnded: {} }
  const levels = project.at % 7 === 0 ? levelsOfToday(true) : { ...newLevels(), investigate: project.at % 3 === 0 ? 'ask' : 'self' }
  autopilot.projects[id] = { levels, since: null }
  const wanted = candidatesOf({ project: id, bugs: own, rollouts: rollouts.filter((entry) => entry.ticket === id), holds: {}, holdsEnded: {}, fullstack: FULLSTACK, jobs: jobs.filter((entry) => entry.ticket === id), watching: on, now })
  const { propose } = planOf(wanted, { policy: { on, levels }, since: null, paused: false, today: { runs: 0, cost: 0 }, limits: autopilot.limits })
  for (const candidate of propose) proposals = reconcileProposals(proposals, id, [...proposals.filter((known) => known.project === id), candidate], ago(spread(0.02, 1.5) * DAY), () => uuid(`proposal-${candidate.key}`)).proposals
}
data('automation.json', automation)
data('autopilot.json', autopilot)
data('proposals.json', { proposals, acts: {} })
data('jobs.json', { jobs: jobs.sort((left, right) => left.createdAt.localeCompare(right.createdAt)), daily: {}, sessions: {} })
data('improvements.json', { projects: improvements })

/* ---------- conversations, waits, sessions ---------- */
const talking = take(projects, 7)
data('orchestrators.json', Object.fromEntries(talking.map((project, at) => {
  const age = spread(0.1, 3) * DAY
  const [bug] = project.subs
  return [project.ticket.id, { sessionId: uuid(`lead-${project.ticket.id}`), cwd: null, machine: project.machine, started: true, fallbackUntil: null, messages: [{ role: 'me', text: pick(['What is still open before we can release?', 'Which pull request should I read first?', 'Is the order of the stack still right?']), at: ago(age + 5 * MIN) }, { role: 'claude', text: at < 3 ? 'The code of this ticket is merged and works on demo. I suggest to move it.' : 'Three pull requests wait for your review. Read the oldest first: four others stand on it.', at: ago(age), model: 'claude-opus-5-5', ...(at < 3 ? { actions: [{ kind: 'state', ticket: bug.ticket.id, state: 'Done', text: `Move ${bug.ticket.id} to Done`, status: 'proposed' }] } : {}) }] }]
})))
const REASONS = ['Product confirms how long a draft is kept', 'Support asks the vendor for an example file', 'Legal checks the text of the email', 'The bank answers about the cut-off time', 'Design sends the empty state']
data('waits.json', { waits: take(projects.filter((project) => project.prs.length < 10), 5).map((project, at) => {
  const since = spread(2, 8) * DAY
  const base = { ticket: project.ticket.id, reason: REASONS[at], thread: slack('C1', since), since: ago(since), until: ago(at === 1 ? HOUR : -3 * DAY), state: at === 0 ? 'answered' : at === 1 ? 'timeout' : 'waiting', checkedAt: ago(20 * MIN), reply: at === 0 ? { who: 'Pat Product', at: ago(3 * HOUR), text: 'Ninety days is fine, go ahead.', label: 'approved' } : null, ping: at === 1 ? 'Hi, a friendly ping on this one. Could you take a look when you have a moment? Thanks!' : null, pingSentAt: null }
  return base
}), checkedAt: ago(20 * MIN), error: null })
const herdr = { 'dev-vm': [], homebox: [], 'anchor-mac': [] }
const ASKS = ['Keep the return button on cancelled invoices?', 'Two tests need a real bank. Skip them?', 'Rename the column now or later?', 'May I delete the old handler?', 'Which of the two designs is the last one?']
for (const [at, project] of take(projects, 11).entries()) herdr[project.machine].push({ name: `${project.ticket.id.toLowerCase()}-s${between(1, Math.min(12, project.prs.length))}`, agent: 'claude', agent_status: at < 5 ? 'blocked' : 'working', pane_id: `p-${at + 1}`, workspace_label: project.ticket.id.toLowerCase(), terminal_title_stripped: at < 5 ? ASKS[at] : pick(['Writing the tests', 'Running go test', 'Reading the spec', 'Fixing the lint errors']) })
save('herdr.json', herdr)
// What the made-up machines say about themselves (see sandbox/bin/load.cjs).
mkdirSync(path.join(root, 'load'), { recursive: true })
for (const [host, load] of Object.entries({ 'dev-vm': { cpus: 16, busy: 0.82, load1: 13.4, freeGb: 9, totalGb: 64 }, homebox: { cpus: 12, busy: 0.31, load1: 3.6, freeGb: 38, totalGb: 64 }, 'anchor-mac': { cpus: 10, busy: 0.12, load1: 1.1, freeGb: 14, totalGb: 32 } })) writeFileSync(path.join(root, 'load', `${host}.json`), JSON.stringify(load))

/* ---------- 30 days of events ---------- */
const log = []
const event = (age, type, over) => age < 30 * DAY && log.push({ id: `scale-${log.length}`, at: ago(Math.max(MIN, age)), type, by: 'app', ...over })
const costOf = (spent) => ({ cost: Number(spent.toFixed(2)), added: Number(spent.toFixed(2)) })
const titleOf = (pr) => worldOf.get(pr.number).title.replace(/ \[.*/, '')
for (const pr of all.filter((entry) => entry.project)) {
  const key = `${REPO}#${pr.number}`
  const base = { pr: key, ticket: pr.ticket }
  for (let cycles = ['ready', 'waiting', 'fix'].includes(pr.status) ? 0 : between(0, 2), at = 0; at < cycles; at += 1) {
    const age = (pr.mergedAge ?? 0) + spread(2, 40) * HOUR
    event(age, 'review.sent', { ...base, by: 'you', text: `Sent your review of #${pr.number}`, data: { comments: between(1, 9), cycle: at + 1 } })
    event(age - MIN, 'run.started', { ...base, text: 'review started', data: { key, kind: 'review' } })
    event(age - between(5, 40) * MIN, 'run.finished', { ...base, text: 'review finished', data: { key, kind: 'review', status: chance(0.94) ? 'done' : 'error', host: onMachine(pr), session: uuid(`pr-${pr.number}`), ms: between(3, 35) * MIN, tools: between(10, 140), ...costOf(spread(0.1, 1.6)), context: between(40, 600) * 1000 } })
    event(age - HOUR, 'blocked.entered', { text: `Replies to read · #${pr.number}`, item: `pr:${key}`, data: { key: `replies:pr:${key}#${at}` } })
    event(age - HOUR - spread(0.1, 8) * HOUR, 'blocked.left', { text: `replies:pr:${key}`, data: { key: `replies:pr:${key}#${at}` } })
  }
  if (isOpen(pr)) continue
  event(pr.mergedAge + 2 * HOUR, 'merge.queued', { ...base, by: 'you', text: `Queued #${pr.number}: ${titleOf(pr)}` })
  if (chance(0.08)) event(pr.mergedAge + HOUR, 'merge.stopped', { ...base, text: `#${pr.number} stopped: it conflicts with master` })
  event(pr.mergedAge, 'merge.merged', { ...base, where: 'github', url: url(pr.number), text: `Merged #${pr.number} into master`, data: { title: titleOf(pr) } })
  event(pr.mergedAge + HOUR, 'clicks', { pr: key.toLowerCase(), by: 'you', text: 'clicks', data: { count: between(4, 60) } })
}
for (const ticket of tickets) if (ticket.state === 'Ready for QA' || (ticket.state === 'Done' && ticket.parent)) {
  const age = ticket.completedAt ? now - Date.parse(ticket.completedAt) : spread(0.5, 10) * DAY
  event(age, 'ticket.moved', { ticket: ticket.id, where: 'linear', text: `Moved ${ticket.id} to ${ticket.state}`, data: { project: ticket.parent, action: 'move', from: 'In Review', to: ticket.state }, undo: { kind: 'ticket-state', data: { ticket: ticket.id, from: 'In Review', to: ticket.state } } })
}
const KIND_WORDS = { investigate: 'Investigate a bug', fix: 'Fix a backend bug', verify: 'Dev test a fix on demo', devtest: 'Dev test', monitor: 'Check the feature in production', 'done-report': 'Report what is still open', replies: 'Read the replies in Slack', handover: 'Hand a frontend bug to the fullstack developer', 'spec-sync': 'Compare the spec with Slack' }
for (const entry of jobs) event(now - Date.parse(entry.finishedAt), `job.${entry.state}`, { by: entry.by, ticket: entry.ticket, text: `${KIND_WORDS[entry.kind]} · ${entry.subject}: ${entry.state === 'failed' ? 'failed' : 'finished'}`, data: { job: entry.id, kind: entry.kind, ...(typeof entry.result?.fixed === 'boolean' ? { fixed: entry.result.fixed } : {}) } })
for (let day = 0; day < 30; day += 1)
  for (const project of take(projects, 9)) {
    const age = (day + random()) * DAY
    const id = project.ticket.id
    const action = pick(['investigate', 'check-demo', 'scan', 'fix', 'move'])
    const what = { investigate: 'Investigate a bug', 'check-demo': 'Check a fix on demo', scan: 'Collect improvement requests from Slack', fix: 'Open a draft fix PR', move: 'Move a ticket to Ready for QA' }[action]
    if (chance(0.6)) event(age, 'autopilot.run', { ticket: id, text: `Autopilot started: ${what}`, data: { project: id, action, key: `${action}:${day}`, run: `job:${uuid(`${id} ${day}`)}`, counts: action !== 'move', subject: null } })
    else event(age, chance(0.9) ? 'proposal.accepted' : 'proposal.dismissed', { by: 'you', ticket: id, text: `You said ${chance(0.9) ? 'yes' : 'no'}: ${what}`, data: { project: id, action, count: 1 } })
    event(age - 20 * MIN, 'run.finished', { text: 'job finished', ticket: id, data: { key: `job:${uuid(`${id} ${day}`)}`, kind: `job:${action === 'check-demo' ? 'verify' : action}`, status: 'done', host: project.machine, session: uuid(`${id} ${day}`), ms: between(2, 25) * MIN, tools: between(5, 90), ...costOf(spread(0.05, 0.9)), context: between(30, 300) * 1000 } })
  }
for (let day = 0; day < 12; day += 1) event((day + 0.4) * DAY, 'fold.audit', { by: 'you', pr: `${REPO}#${pick(mine).number}`, text: 'You checked a folded step: it was mechanical', data: { kind: 'rename', hidLogic: false, step: 'helpers.go' } })
for (const { title, createdAt } of work.filter((entry) => entry.kind === 'alert')) event(now - Date.parse(createdAt) - 10 * MIN, 'job.done', { by: 'you', text: `Investigated: ${title}`, data: { kind: 'investigate' } })
writeFileSync(path.join(root, 'data', 'events.jsonl'), log.sort((left, right) => left.at.localeCompare(right.at)).map((entry) => `${JSON.stringify(entry)}\n`).join(''))

/* ---------- the rest of the app's files ---------- */
const share = (lines, read) => ({ lines, read: Math.round(lines * read) })
data('review-weeks.json', { merged: all.filter((pr) => pr.project && !isOpen(pr) && pr.mergedAge < 35 * DAY).map((pr) => ({ pr: `${REPO}#${pr.number}`, mergedAt: ago(pr.mergedAge), tags: { logic: share(between(20, 300), spread(0.7, 1)), plumbing: share(between(5, 120), spread(0.1, 0.6)), mechanical: share(between(5, 200), spread(0, 0.2)) }, unread: [], bug: pr.bug ? pr.ticket : null, removed: [] })) })
data('merge-queue.json', { entries: queue })
data('config.json', { linearApiKey: 'lin_api_sandbox', qaCreators: [{ id: 'user-Quinn Tester', name: 'Quinn Tester' }] })
data('projects.json', { projects: shuffled([...projects, ...finished]).map(({ ticket }) => ({ ticket: ticket.id, addedAt: ticket.createdAt })) })
data('archived-projects.json', { projects: archived.map((project, at) => ({ ticket: project.ticket.id, title: project.definition[0], archivedAt: ago((at + 1) * 11 * DAY), addedAt: project.ticket.createdAt, position: at, tickets: [project.ticket.id, ...project.subs.map(({ ticket }) => ticket.id)], prs: project.prs.map((pr) => ({ repo: REPO, number: pr.number })) })) })
data('machines.json', { machines: ['anchor-mac', 'homebox'].map((name) => ({ id: name, name, host: name, account: 'mine' })), projects: Object.fromEntries(projects.map((project) => [project.ticket.id, project.machine])), prs: Object.fromEntries(checkedOut.filter((pr) => onMachine(pr) !== 'dev-vm').map((pr) => [`${REPO}#${pr.number}`, onMachine(pr)])), investigations: 'anchor-mac' })
data('favorites.json', { items: [projects[0], projects[5], projects[11]].map(({ ticket }) => ({ kind: 'ticket', id: ticket.id })) })
data('future-ideas.json', { ideas: [['Show CI minutes per PR', 'In Activity.'], ['One page per teammate', 'What they review and what waits for them.']].map(([title, text], at) => ({ id: `f-${at + 1}`, title, text, status: 'later', addedAt: ago((at + 2) * 5 * DAY) })) })
data('work-alerts.json', { alerts, loadedAt: ago(10 * MIN), error: null, removed: [] })
data('work-check.json', { lastDay: new Date(now).toISOString().slice(0, 10) })
data('slack-channels.json', { channels: ['#production', '#rnd-escalations', ...projects.map((project) => `#${project.definition[1]}`)], loadedAt: ago(HOUR), error: null })
data('desk.json', { since: ago(30 * DAY), marks: {}, areas: {} })
data('order-log.json', { entries: mine.filter((pr) => pr.status === 'review' || pr.status === 'asks').map((pr, at) => ({ id: `order-${at}`, pr: `${REPO}#${pr.number}`, cycle: 1, reason: 'first order', typesFirst: false, headSha: worldOf.get(pr.number).sha, sessionId: uuid(`pr-${pr.number}`), pendingFiles: pr.change.files.length, pendingLines: 90, startedAt: ago(3 * DAY), status: 'done', finishedAt: ago(3 * DAY - 4 * MIN), durationMs: 4 * MIN, sections: pr.change.steps.length, unsortedLines: 0, toolCalls: between(8, 60) })) })
save('world.json', { viewer: 'alex', viewerName: ME, people: PEOPLE, tickets, prs: world })
save('later.json', {})
save('answers.json', JSON.parse(readFileSync(new URL('./answers.json', import.meta.url), 'utf8')))

const clones = machineClones(root, checkedOut.map((pr) => pr.head))
// A new session fetches its branch from here, as it would from GitHub.
for (const pr of world.filter((candidate) => candidate.state === 'OPEN')) clones.git(path.join(root, 'origin', REPO), 'update-ref', `refs/pull/${pr.number}/head`, 'master')
for (const pr of checkedOut) clones.worktree(onMachine(pr), pr.head, String(pr.number))
console.log(`Scale: ${projects.length} projects (${finished.length} finished, ${archived.length} archived), ${world.length} PRs (${world.filter((pr) => pr.state === 'OPEN').length} open), ${tickets.length} tickets, ${work.length} work items, ${jobs.length} jobs, ${proposals.length} proposals, ${log.length} events in ${root}`)
