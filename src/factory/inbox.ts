import { bugCandidates, type DeskCandidate, improvementCandidates, orchestratorCandidate, sigOf, ticketBugHref, TICKET_BUG_KINDS, STEP_DONE_NOTE } from '../hub/desk'
import { bugOutcome, parseDevtest } from '../hub/devtest'
import { type HubPr, prLink } from '../hub/hub'
import { isFinished } from '../hub/hubFold'
import { failureLine, type Job, JOB_TITLE, jobSummary, laneOf, needsYou, refixRequest } from '../hub/jobs'
import { hiddenByWait, type Wait, waitCandidates } from '../hub/waits'
import { openAudits } from '../work/buildGate'
import { buildRows } from '../work/buildProgress'
import { type DecisionScope, decisionsOf, openDecisions, unsentDecisions } from '../work/decisions'
import { taskStartedAt } from '../work/task'
import { fixTicketOf, investigationState, STEP_LABEL, titleOf } from '../work/work'
import { failedChecksOf } from './autopilotWork'
import { alertId, featureId, type ItemIds, itemIds, prId, readId, taskId, workItemId } from './ids'
import { type Inbox, type InboxAction, type InboxBucket, type InboxFacts, type InboxRow, type InboxRule, type InboxTone, SHAPE, type WorkFact } from './inboxTypes'
import { mayAsk } from './prOver'
import { splitRows } from './inboxMarks'
import { afterDone } from './itemDone'
import { proposalWords } from './leadProposal'
import { namedTitle } from './inboxAutopilot'
import { isWorkingOn, repliesText } from './reviewFact'
import { previewWords } from './stage'
import { JOB_TITLE_THEN, STEP_LABEL_THEN, wordsThen } from './savedWords'
import { checkPurpose } from '../work/auditWords'
import { plainLine } from '../lib/plainLine'
import { sliceWord } from '../lib/prTitle'
import { missedText, missedTimers } from './watchdog'
import { type MoreTickets, NOWHERE, type Place, type Places, placesOf, sayNamed, teamsOf, ticketNamed } from './projectOf'
import { type StackGraph, stackGraph } from './stackGraph'
import { vpnHint } from '../hub/vpn'

export * from './inboxTypes'

export const FIX_TRIES = 3
const LINES_A_MINUTE = 16

const WHY: Record<InboxRule, [here: string, leaves: string]> = {
  'merge-stopped': ['the merge stopped', 'the merge goes on or you stop merging'],
  'merge-waits': ['the merge needs something only you can give', 'the merge goes on or you stop merging'],
  question: ['Claude asked and cannot go on without your answer', 'you answer'],
  replies: ['Claude answered your review', 'you read them'],
  changed: ['the PR changed after you approved it', 'you approve it again'],
  'failed-step': ['something stopped before it was done', 'it runs again and works, or you clear it'],
  decision: ['Claude finished a step and the next one waits for your choice', 'you choose'],
  alert: ['Claude looked into it, and you choose what happens next', 'you pick a next step or close it'],
  session: ['Claude asks you something in a terminal', 'you answer it there'],
  proposal: ['this action is set to Ask me', 'you say yes or not now'],
  review: ['it is ready for your review', 'you approve it, send a review, or it merges'],
  'failed-check': ['the check on demo did not pass', 'a new fix passes the check, or you mark the result as seen'],
  'update-stopped': ['updating the stack stopped on a conflict', 'the conflict is resolved'],
  'changes-requested': ['a teammate asked for changes, which blocks the merge', 'they approve or dismiss their review'],
  'wait-over': ['something you waited for happened, or took too long', 'you stop waiting or wait again'],
  'reopen-ask': ['something was found on a feature you closed, and it stays closed until you decide', 'you choose Reopen or Ignore, or the bug is closed'],
  reopened: ['a feature you closed was opened again for a bug, so it is in Verify', 'you start on the bug, or close the feature again'],
  machine: ['the app cannot work on this machine', 'the machine answers again'],
  timer: ['the app does this work again and again, and it stopped', 'it works again'],
  unreachable: ['the app could not read this, so Work may miss things', 'it can be read again'],
  'teammate-review': ['a teammate asked for your review', 'you review it on GitHub or they take the request back'],
  'teammate-comment': ['a teammate wrote on your PR', 'you answer on GitHub, or clear it'],
  'make-a-rule': ['you asked for the same change several times', 'you make it a rule or say not now'],
  'new-bug': ['a bug was found', 'you clear it or its ticket is closed'],
  'tool-notes': ['you left notes about the app', 'they are handed to Claude or marked as handled'],
  improvement: ['someone asked for an improvement', 'you build it, ignore it, or wait'],
  'fold-audit': ['one folded step a day is picked for you to check', 'you check it'],
  answer: ['Claude answered in a conversation', 'you write back, or clear it'],
  report: ['Claude finished something you can read', 'you open it'],
  'next-step': ['the next step is yours and nothing waits on it', 'you take the step, or clear it'],
}

interface Draft {
  key: string
  item: string
  rule: InboxRule
  bucket: InboxBucket
  what: string
  name?: string
  subject?: string
  detail: string
  // The same line in the words it had before 26 Dec 2026: rows you cleared or snoozed are remembered by it.
  was?: string
  since?: string | null
  project?: string | null
  pr?: { repo: string; number: number } | null
  blocks?: number
  // What waits, by id. Several rows of a project can hold back the same thing, and it is counted once.
  holds?: string[]
  blocksText?: string | null
  effort?: string | null
  why?: string
  tone?: InboxTone
  primary: InboxAction
  secondary?: InboxAction[]
  signature?: string
  replies?: string | null
  deskKey?: string | null
  escalation?: boolean
}

const plural = (count: number, one: string) => `${count} ${one}${count === 1 ? '' : 's'}`
const upperFirst = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)
// The name Claude keeps its capital, also in the middle of a line.
const lowerFirst = (text: string) => (text.startsWith('Claude') ? text : text.charAt(0).toLowerCase() + text.slice(1))
const oneLine = (text: string, max = 240) => {
  const line = text.replace(/\s+/g, ' ').trim()
  return line.length > max ? `${line.slice(0, max - 1)}…` : line
}
const plainTitle = (title: string) => title.replace(/\s*\[[A-Za-z][A-Za-z0-9]*-\d+\]/g, '').trim() || title
const orNull = (at: string | null | undefined) => (at && Number.isFinite(Date.parse(at)) ? at : null)

export interface HoldingRow extends InboxRow {
  holds: string[]
}

const rowOf = (draft: Draft): HoldingRow => {
  const [here, leaves] = WHY[draft.rule]
  const blocks = draft.blocks ?? 0
  const blocksText = draft.blocksText === undefined ? (blocks > 0 ? `blocks ${plural(blocks, 'PR')}` : null) : draft.blocksText
  const tone = draft.tone ?? 'you'
  const detail = oneLine(plainLine(draft.detail))
  const since = orNull(draft.since)
  return {
    key: draft.key,
    item: draft.item,
    project: draft.project ?? null,
    place: NOWHERE,
    pr: draft.pr ? { id: prId(draft.pr.repo, draft.pr.number), repo: draft.pr.repo, number: draft.pr.number } : null,
    rule: draft.rule,
    bucket: draft.bucket,
    what: draft.what,
    name: plainLine(draft.pr ? plainTitle(draft.name ?? '') : (draft.name ?? '')),
    title: plainLine([draft.what, draft.subject ?? (draft.pr ? `#${draft.pr.number}` : draft.name), blocksText].filter(Boolean).join(' · ')),
    detail,
    since,
    blocks,
    holds: draft.holds ?? Array.from({ length: blocks }, (_, at) => `${draft.key}/${at}`),
    blocksText,
    effort: draft.effort ?? null,
    why: `Here because ${draft.why ?? here}. Leaves when ${leaves}.`,
    tone,
    shape: SHAPE[tone],
    primary: draft.primary,
    secondary: draft.secondary ?? [],
    mutable: draft.rule !== 'merge-stopped',
    ...(draft.escalation ? { escalation: true as const } : {}),
    signature: `${draft.rule}|${draft.signature ?? `${oneLine(draft.was ?? wordsThen(draft.detail))}|${since ?? ''}`}`,
    replies: draft.replies ?? null,
    deskKey: draft.deskKey ?? null,
  }
}

export const reviewMinutes = (lines: number): string => {
  const minutes = lines / LINES_A_MINUTE
  if (minutes <= 5) return `~${Math.max(2, Math.ceil(minutes))} min review`
  if (minutes <= 60) return `~${Math.ceil(minutes / 5) * 5} min review`
  return `~${Math.round(minutes / 30) / 2} h review`
}

const open = (label: string, href: string): InboxAction => ({ label, kind: 'open', href })
const ask = (label: string, method: 'POST' | 'DELETE', path: string, body?: Record<string, unknown>, href?: string): InboxAction => ({ label, kind: 'request', href, request: { method, path, body } })
const refPath = (path: string, pr: { repo: string; number: number }) => `${path}?ref=${encodeURIComponent(`${pr.repo}#${pr.number}`)}`
const projectHref = (ticket: string) => `?item=${encodeURIComponent(`feature:${ticket}`)}`
const jobsPath = (ticket: string) => `/api/jobs?ticket=${encodeURIComponent(ticket)}`
const deskPrKey = (pr: { repo: string; number: number }) => `pr:${pr.repo}#${pr.number}`

interface PrPlace {
  pr: HubPr
  project: string | null
  finished: boolean
}

interface Context {
  facts: InboxFacts
  now: number
  ids: ItemIds
  graph: StackGraph
  prs: Map<string, PrPlace>
  waitingSlices: Map<string, string[]>
  places: Places
}

const prPlacesOf = (facts: InboxFacts): Map<string, PrPlace> => {
  const places = new Map<string, PrPlace>()
  const put = (pr: HubPr, project: string | null, finished: boolean) => {
    const id = prId(pr.repo, pr.number)
    const before = places.get(id)
    if (!before || (before.finished && !finished)) places.set(id, { pr, project, finished })
  }
  for (const project of facts.projects) for (const pr of project.prs) put(pr, project.ticket, isFinished(project))
  for (const pr of facts.loosePrs) put(pr, null, false)
  return places
}

const createdTicket = (jobs: readonly Job[], report: Job, title: string): string | null => {
  const outcome = bugOutcome(title, report.dismissed ?? [], jobs.filter((job) => job.ticket === report.ticket))
  return outcome.state === 'created' ? outcome.id : null
}

export const idsOfFacts = (facts: Pick<InboxFacts, 'projects' | 'work' | 'bugs' | 'alerts' | 'jobs' | 'improvements'>): ItemIds =>
  itemIds({
    projects: facts.projects.map((project) => project.ticket),
    work: facts.work.map((item) => ({ id: item.id, kind: item.kind, ticket: item.ticket, fixTicket: item.fix?.ticket ?? null, archived: item.archived, createdAt: item.createdAt, links: item.links })),
    bugs: facts.bugs,
    alerts: facts.alerts,
    devtestBugs: facts.jobs.flatMap((job) => (job.kind === 'devtest' && job.state === 'done' ? (parseDevtest(job.result)?.bugs ?? []).map((bug, index) => ({ job: job.id, index, ticket: createdTicket(facts.jobs, job, bug.title) })) : [])),
    improvements: Object.entries(facts.improvements).flatMap(([project, items]) => items.map((item) => ({ project, id: item.id }))),
  })

type PlaceFacts = Pick<InboxFacts, 'projects' | 'work' | 'bugs' | 'reopened' | 'reopenAsks' | 'families' | 'prTickets'>

export const moreTicketsOf = (facts: PlaceFacts): MoreTickets => ({
  features: [...facts.work.flatMap((item) => (item.kind === 'ticket' && item.ticket ? [{ ticket: item.ticket, title: titleOf(item) }] : [])), ...(facts.reopened ?? []), ...(facts.reopenAsks ?? [])],
  tickets: [
    ...facts.bugs.map((bug) => ({ ticket: bug.ticket, title: bug.title, project: bug.project })),
    ...facts.work.flatMap((item) => {
      const ticket = item.kind === 'ticket' ? null : (fixTicketOf(item) ?? item.ticket)
      return ticket ? [{ ticket, title: titleOf(item), project: null }] : []
    }),
  ],
  families: facts.families,
  prTickets: facts.prTickets,
})

const FIRST_WORD = /^\S+/
const ownTicket = (text: string, teams: ReadonlySet<string>) => ticketNamed([FIRST_WORD.exec(text.trim())?.[0] ?? ''], teams)

// Tickets the Inbox talks about that no project lists: Linear has to say where they belong.
export const strangeTickets = (facts: Pick<InboxFacts, 'projects' | 'work' | 'alerts' | 'sessions' | 'waits' | 'prTickets'>): string[] => {
  const teams = teamsOf(facts.projects)
  const listed = new Set(facts.projects.flatMap((project) => [project.ticket, ...project.tickets.map((ticket) => ticket.id)]).map((id) => id.toUpperCase()))
  const named = [
    ...Object.values(facts.prTickets ?? {}),
    ...facts.work.filter((item) => !item.archived).flatMap((item) => [fixTicketOf(item) ?? item.ticket, ownTicket(titleOf(item), teams)]),
    ...facts.alerts.filter((alert) => !alert.handled).map((alert) => ownTicket(alert.title, teams)),
    ...facts.sessions.map((session) => session.ticket),
    ...facts.waits.map((wait) => wait.ticket),
  ]
  return [...new Set(named.flatMap((id) => (id ? [id.toUpperCase()] : [])))].filter((id) => !listed.has(id) && teams.has(id.split('-')[0]))
}

// What a row is about says where it belongs: its PR, else its ticket, else the project it was filed under.
const placeOfRow = (places: Places, teams: ReadonlySet<string>, row: InboxRow): Place => {
  if (row.pr) {
    const place = places.ofPr(row.pr)
    return place.project || !row.project ? place : places.of(row.project)
  }
  const ticket = readId(row.item)?.ticket ?? row.project ?? ownTicket(row.name, teams)
  return ticket ? places.of(ticket, row.project) : NOWHERE
}

const inPlace = (places: Places, teams: ReadonlySet<string>) => (row: HoldingRow): HoldingRow => {
  const place = placeOfRow(places, teams, row)
  return { ...row, place, project: place.project?.id ?? null }
}

const dependentsOf = (slices: WorkFact['slices'], id: string): string[] => {
  const found = new Set<string>()
  const look = [id]
  for (let next = look.shift(); next !== undefined; next = look.shift())
    for (const slice of slices)
      if (slice.dependsOn.includes(next) && slice.id !== id && !found.has(slice.id)) {
        found.add(slice.id)
        look.push(slice.id)
      }
  return [...found]
}

const sliceKey = (item: Pick<WorkFact, 'id'>, slice: string) => `${item.id}/${slice}`

const waitingSlicesOf = (facts: InboxFacts): Map<string, string[]> => {
  const waiting = new Map<string, string[]>()
  for (const item of facts.work) {
    if (item.archived || !item.launch || item.slices.length === 0) continue
    const project = facts.projects.find((candidate) => candidate.ticket === item.ticket)
    if (!project) continue
    const rows = buildRows(item.slices, item.buildMarks ?? {}, project.prs, item.running)
    const withoutPr = new Set(rows.filter((row) => row.pr === null && row.state !== 'done').map((row) => row.slice.id))
    for (const row of rows) {
      const pr = project.prs.find((candidate) => candidate.number === row.pr?.number)
      const waits = pr ? dependentsOf(item.slices, row.slice.id).filter((id) => withoutPr.has(id)) : []
      if (pr && waits.length > 0) waiting.set(prId(pr.repo, pr.number), waits.map((id) => sliceKey(item, id)))
    }
  }
  return waiting
}

const blocksOfPr = (context: Context, id: string): Pick<Draft, 'blocks' | 'holds' | 'blocksText'> => {
  const stacked = context.graph.nodes.get(id)?.blocks ?? []
  const waiting = context.waitingSlices.get(id) ?? []
  const [prs, slices] = [stacked.length, waiting.length]
  const holds = [...stacked, ...waiting]
  if (slices === 0) return { blocks: prs, holds }
  return { blocks: prs + slices, holds, blocksText: `blocks ${[prs > 0 ? plural(prs, 'PR') : '', plural(slices, 'part')].filter(Boolean).join(' and ')}` }
}

/* ---------- the merge queue ---------- */

export type QueueNeed = 'changed' | 'approve' | 'teammate' | 'other'

// The queue says why it waits in words only (`nextMergeStep`); the test runs both together so they cannot drift apart.
export const queueNeedOf = (note: string): QueueNeed =>
  /^its logic changed since you approved/.test(note) ? 'changed' : /^waits for your approval/.test(note) ? 'approve' : /^GitHub needs a review approval/.test(note) ? 'teammate' : 'other'

const queueRows = (context: Context): { rows: HoldingRow[]; taken: Set<string> } => {
  const taken = new Set<string>()
  const rows = context.facts.queue.flatMap((entry): HoldingRow[] => {
    if (entry.state === 'merged') return []
    const pr = { repo: `${entry.owner}/${entry.repo}`, number: entry.number }
    const id = prId(pr.repo, pr.number)
    taken.add(id)
    const base = {
      item: id,
      pr,
      bucket: 'blocked' as const,
      name: entry.title,
      detail: upperFirst(entry.note.split('\n')[0]),
      project: context.prs.get(id)?.project ?? null,
      ...blocksOfPr(context, id),
    }
    const stopMerging = ask('Stop merging', 'DELETE', refPath('/api/merge-queue', pr))
    if (entry.state === 'stopped')
      return [
        rowOf({
          ...base,
          key: `merge:${id}`,
          rule: 'merge-stopped',
          what: 'Merge stopped',
          since: entry.checkedAt ?? entry.queuedAt,
          effort: '~5 min',
          tone: 'stopped',
          primary: open('Resolve', prLink(pr)),
          secondary: [ask('Try again', 'POST', refPath('/api/merge-queue/retry', pr), { hint: '' }), stopMerging],
        }),
      ]
    const need = entry.needsYou ? queueNeedOf(entry.note) : 'teammate'
    if (need === 'teammate') return []
    const lines = linesOf(context.prs.get(id)?.pr)
    const waits = { ...base, since: entry.queuedAt, primary: open(need === 'other' ? 'Open' : 'Review changes', prLink(pr)), secondary: [stopMerging], deskKey: deskPrKey(pr) }
    if (need === 'changed') return [rowOf({ ...waits, key: `changed:${id}`, rule: 'changed', what: 'Changed since approval', effort: lines })]
    if (need === 'approve') return [rowOf({ ...waits, key: `review:${id}`, rule: 'review', what: 'Ready to review', why: 'the merge waits for your approval', effort: lines, primary: open('Start review', prLink(pr)) })]
    return [rowOf({ ...waits, key: `merge:${id}`, rule: 'merge-waits', what: 'Merge waits for you' })]
  })
  return { rows, taken }
}

const nameIn = (context: Context, ticket: string) => context.places.nameOf(ticket) || ticket
const linesOf = (pr: HubPr | undefined) => (pr ? reviewMinutes(pr.additions + pr.deletions) : null)

/* ---------- your PRs ---------- */

const prRows = (context: Context, taken: ReadonlySet<string>): HoldingRow[] =>
  [...context.prs].flatMap(([id, { pr, project, finished }]): HoldingRow[] => {
    const { facts } = context
    if (finished || taken.has(id) || pr.state !== 'open' || pr.status === 'queued' || facts.busyPrs.has(id)) return []
    const review = facts.reviews[id]
    if (review && isWorkingOn(review)) return []
    const base = { item: id, pr, name: pr.title, project, deskKey: deskPrKey(pr), ...blocksOfPr(context, id) }
    const asks = review && !review.approved ? review.questions : []
    const rows: HoldingRow[] = []
    if (asks.length > 0 || (!review && pr.status === 'asks'))
      rows.push(
        rowOf({
          ...base,
          key: `question:${id}`,
          rule: 'question',
          bucket: 'blocked',
          what: asks.length > 0 && review?.discussed === asks.length ? (asks.length > 1 ? `${asks.length} questions discussed, not answered` : 'Question discussed, not answered') : asks.length > 1 ? `${asks.length} questions from Claude` : 'Question from Claude',
          detail: asks.length > 1 ? `${asks[0]} and ${asks.length - 1} more` : (asks[0] ?? pr.detail),
          since: review?.repliedAt,
          effort: `~${Math.max(1, asks.length) * 2} min answer`,
          primary: { label: 'Answer', kind: 'answer', href: prLink(pr) },
          signature: asks.length > 0 ? asks.join('|') : undefined,
          replies: asks.join('|'),
        }),
      )
    // With a question open, replies that did what you asked can wait: they are read while answering. One Claude left as is cannot.
    if (review?.unread && (asks.length === 0 || review.leftAsIs > 0))
      rows.push(
        rowOf({
          ...base,
          key: `replies:${id}`,
          rule: 'replies',
          bucket: 'blocked',
          what: 'Replies to read',
          detail: repliesText(review),
          since: review.repliedAt,
          effort: `~${Math.max(2, review.done + review.leftAsIs + review.answered)} min read`,
          primary: open('Read', prLink(pr)),
          replies: review.repliedAt,
        }),
      )
    if (rows.length > 0) return rows
    // The hub says "with Claude" until your next review; once its replies are read the next move is yours.
    const repliesRead = review !== undefined && !review.approved && review.finishedAt !== null && pr.status === 'claude'
    const reviewing = pr.status === 'review' || repliesRead
    if (pr.status !== 'ready' && !reviewing && pr.status !== 'changed') return []
    const gate = facts.preReview?.[id]
    const redChecks = gate?.checks === 'failed' && pr.status === 'ready'
    if (gate && pr.status === 'ready' && !redChecks && gate.review !== 'skipped' && (gate.checks !== 'green' || gate.review !== 'passed')) return []
    const preview = pr.status === 'ready' && !redChecks ? facts.previewTests?.[id] : undefined
    if (preview?.state === 'running') return []
    const hasBugs = preview?.state === 'bugs'
    const changed = pr.status === 'changed'
    const waits = base.blocks ?? 0
    return [
      rowOf({
        ...base,
        key: `${changed ? 'changed' : 'review'}:${id}`,
        rule: changed ? 'changed' : 'review',
        bucket: waits > 0 ? 'blocked' : 'new',
        what: changed ? 'Changed since approval' : redChecks ? 'Checks failed' : hasBugs ? `Not ready: ${preview.note}` : reviewing ? 'In review' : 'Ready to review',
        detail: [changed ? upperFirst(pr.detail) : plainTitle(pr.title), repliesRead ? 'you read the replies, the next review is yours' : reviewing ? pr.detail : '', gate && pr.status === 'ready' ? (redChecks ? 'not ready to review until its checks pass' : lowerFirst(gate.note ?? 'checks passed, Claude checked it first')) : '', hasBugs ? 'found by the test on its preview' : previewWords(preview), waits === 0 ? 'nothing waits on it' : ''].filter(Boolean).join(' · '),
        since: facts.prSince[id],
        effort: reviewMinutes(gate?.unreadLines ?? pr.additions + pr.deletions),
        why: changed ? undefined : waits > 0 ? 'it is ready for your review and other work waits on it' : undefined,
        primary: open(redChecks ? 'Open' : hasBugs ? 'See the bugs' : changed ? 'Review changes' : reviewing ? 'Continue' : 'Start review', hasBugs ? `${prLink(pr)}&tab=preview` : prLink(pr)),
        ...(redChecks || hasBugs ? { tone: 'stopped' as const } : {}),
        signature: `${pr.status}|${pr.headSha}${redChecks ? '|red' : hasBugs ? '|bugs' : ''}`,
      }),
    ]
  })

const teamRows = (context: Context): HoldingRow[] => {
  const { facts } = context
  const place = (word: { repo: string; number: number }) => {
    const id = prId(word.repo, word.number)
    return { id, known: context.prs.get(id) }
  }
  const pr = (word: { repo: string; number: number }) => ({ repo: word.repo, number: word.number })
  return [
    ...facts.changesRequested.map((word) => {
      const { id, known } = place(word)
      return rowOf({ key: `changes:${id}:${word.by}`, item: id, rule: 'changes-requested', bucket: 'blocked', what: `Changes requested by ${word.by}`, pr: pr(word), name: known?.pr.title, project: known?.project, detail: word.text ? `"${word.text}"` : 'They left no text', since: word.at, replies: word.at, primary: open('Open', `${prLink(word)}&tab=conversation`), ...blocksOfPr(context, id) })
    }),
    ...facts.comments.map((word) => {
      const { id, known } = place(word)
      return rowOf({ key: `comment:${id}`, item: id, rule: 'teammate-comment', bucket: 'new', what: `${word.by} commented`, pr: pr(word), name: known?.pr.title, project: known?.project, detail: `"${word.text}"`, since: word.at, replies: word.at, primary: open('Open', `${prLink(word)}&tab=conversation`) })
    }),
    ...facts.reviewRequests.map((asked) => {
      const { id } = place(asked)
      return rowOf({ key: `team:${id}`, item: id, rule: 'teammate-review', bucket: 'new', what: `Review requested by ${asked.author}`, pr: pr(asked), name: asked.title, detail: plainTitle(asked.title), since: asked.at, effort: reviewMinutes(asked.lines), primary: open('Start review', prLink(asked)) })
    }),
    ...(facts.failedRuns ?? []).flatMap((run) => {
      const { id, known } = place(run)
      if (facts.busyPrs.has(id)) return []
      return [rowOf({ key: `run:${id}`, item: id, rule: 'failed-step', bucket: 'blocked', what: run.byRestart ? 'Claude was stopped by a restart' : 'Claude could not finish', pr: pr(run), name: known?.pr.title, project: known?.project, detail: run.byRestart ? `${run.what} · Claude can go on from there` : `${run.what}: ${run.error}`, since: run.at, effort: '~1 min', tone: 'stopped', primary: open(run.byRestart ? 'Continue' : 'Open', prLink(run)), signature: run.at ?? '', ...blocksOfPr(context, id) })]
    }),
    ...(facts.updatesStopped ?? []).flatMap((stopped) => {
      const { id, known } = place(stopped)
      // Claude is on it: the row comes back when it could not resolve it.
      if (facts.busyPrs.has(id)) return []
      return rowOf({ key: `update:${id}`, item: id, rule: 'update-stopped', bucket: 'blocked', what: 'Update stopped', pr: pr(stopped), name: known?.pr.title, project: known?.project, detail: stopped.reason, since: stopped.at, tone: 'stopped', primary: stopped.resolve, secondary: [open('Open', prLink(stopped))], ...blocksOfPr(context, id) })
    }),
  ]
}

/* ---------- work items ---------- */

const scopesOf = (item: WorkFact): DecisionScope[] => (item.kind === 'idea' ? ['idea'] : item.kind !== 'ticket' ? [] : item.launch ? [] : item.stage === 'plan' ? ['plan'] : item.stage === 'split' ? [] : ['clarify'])

// Steps whose result is the thing you decide on: nothing further happens on the item until you say go.
const WAITS_FOR_GO = new Set(['design', 'understand', 'specify', 'plan', 'split', 'task-plan', 'idea-ticket', 'resolve-reply'])

const workItemOf = (context: Context, item: WorkFact) => {
  const id = context.ids.resolve(workItemId(item.id))
  const ticket = fixTicketOf(item)
  return { id, ticket: item.kind === 'alert' ? ticket : item.ticket, name: titleOf(item) }
}

const workRows = (context: Context): HoldingRow[] =>
  context.facts.work.flatMap((item): HoldingRow[] => {
    if (item.archived || item.teamRunning) return []
    const { id, ticket, name } = workItemOf(context, item)
    const href = `?item=${encodeURIComponent(id)}`
    const base = { item: id, name, project: ticket ?? item.project ?? null, since: item.step?.finishedAt ?? item.updatedAt, deskKey: `work:${item.id}`, subject: name }
    if (item.running) {
      const investigating = item.kind === 'alert' && !item.alert
      return investigating ? [rowOf({ ...base, key: `bug:${item.id}`, rule: 'new-bug', bucket: 'new', what: 'New bug from Slack', subject: name, detail: `${ticket ?? 'no ticket yet'} · Claude looks into it on ${item.machineName ?? item.machine}`, was: `${ticket ?? 'no ticket yet'} · investigating on ${item.machineName ?? item.machine}`, since: item.createdAt, tone: 'moving', primary: open('Open', href) })] : []
    }
    if (item.step?.status === 'error')
      return [rowOf({ ...base, key: `step:${item.id}`, rule: 'failed-step', bucket: 'blocked', what: 'Claude could not finish', detail: `${STEP_LABEL[item.step.name] ?? item.step.name}: ${item.step.error || 'it stopped'}`, was: `${STEP_LABEL_THEN[item.step.name] ?? STEP_LABEL[item.step.name] ?? item.step.name}: ${item.step.error || 'it stopped'}`, tone: 'stopped', primary: open('Open', href) })]
    const build = item.kind === 'ticket' ? { blocks: Math.max(1, item.slices.length), holds: item.slices.length > 0 ? item.slices.map((slice) => sliceKey(item, slice.id)) : [sliceKey(item, 'build')], blocksText: 'blocks the build' } : {}
    for (const scope of scopesOf(item)) {
      const set = decisionsOf(item, scope)
      const left = openDecisions(set)
      const unsent = unsentDecisions(set)
      if (left.length > 0)
        return [rowOf({ ...base, ...build, key: `cards:${item.id}`, rule: 'decision', bucket: 'blocked', what: left.length === 1 ? 'Question from Claude' : 'Questions from Claude', detail: `${left[0].question}${left.length > 1 ? ` and ${left.length - 1} more` : ''}`, why: `the ${scope === 'clarify' ? 'spec' : scope} waits for your answers`, effort: `~${left.length * 2} min answer`, primary: { label: 'Answer', kind: 'answer', href, request: { method: 'PUT', path: `/api/work/item?id=${item.id}`, body: { scope, answer: { id: left[0].id } }, textAt: ['answer', 'own'] } }, signature: left.map((question) => question.id).join(',') })]
      if (unsent > 0) return [rowOf({ ...base, ...build, key: `cards:${item.id}`, rule: 'decision', bucket: 'blocked', what: 'Answers not sent', detail: `You answered ${plural(unsent, 'question')}. Claude starts when you press Write answers`, why: 'your answers are saved, but Claude does not have them yet', effort: '~1 min', primary: scope === 'clarify' ? ask('Write answers', 'POST', `/api/work/step?id=${item.id}`, { step: 'answer' }, href) : open('Open', href), signature: `unsent|${unsent}` })]
    }
    const audit = (item.stage === 'plan' || item.stage === 'split' || item.stage === 'build') && !item.launch ? openAudits(item)[0] : undefined
    if (audit) return [rowOf({ ...base, ...build, key: `cards:${item.id}`, rule: 'decision', bucket: 'blocked', what: 'A check before building needs you', detail: `${checkPurpose(audit.name)}: ${audit.note}`, was: `${audit.name}: ${audit.note}`, effort: '~5 min', primary: { label: 'Answer', kind: 'answer', href, request: { method: 'PUT', path: `/api/work/item?id=${item.id}`, body: { auditAnswer: { name: audit.name } }, textAt: ['auditAnswer', 'text'] } } })]
    if (item.kind === 'alert') return alertItemRows(item, base, href)
    if (item.kind === 'task' && item.task) {
      const { report, plan } = item.task
      if (report && report.status !== 'done')
        return [rowOf({ ...base, key: `task:${item.id}`, rule: 'question', bucket: 'blocked', what: report.status === 'waiting' ? 'Question from Claude' : 'A task is stuck', detail: report.waitingFor || report.summary, effort: '~2 min answer', tone: report.status === 'waiting' ? 'you' : 'stopped', primary: report.status === 'waiting' ? { label: 'Answer', kind: 'answer', href, request: { method: 'POST', path: `/api/work/step?id=${item.id}`, body: { step: 'task-run', context: '' }, textAt: ['approve'] } } : open('Open', href) })]
      if (!report && plan.length > 0 && !taskStartedAt(item))
        return [rowOf({ ...base, key: `task:${item.id}`, rule: 'decision', bucket: 'blocked', what: 'Plan to approve', detail: `${plural(plan.length, 'step')}, ${plan.filter((step) => step.asksFirst).length} ask you first`, effort: '~5 min', primary: open('Open', href) })]
    }
    if (item.step?.status !== 'done') return []
    const note = STEP_DONE_NOTE[item.step.name]
    if (WAITS_FOR_GO.has(item.step.name) && !item.launch && !taskStartedAt(item))
      return [rowOf({ ...base, ...build, key: `go:${item.id}`, rule: 'decision', bucket: 'blocked', what: 'Waits for your yes', detail: upperFirst(note ?? `${STEP_LABEL[item.step.name]}: done, check it`), was: item.step.name === 'split' ? 'Plan split into slices, review it before the build' : upperFirst(note ?? `${STEP_LABEL_THEN[item.step.name] ?? STEP_LABEL[item.step.name]}: done, check it`), effort: '~5 min', primary: open('Open', href) })]
    if (item.step.name === 'launch' || item.step.name === 'create-ticket' || item.step.name === 'close') return []
    if (item.step.name === 'task-run') return [rowOf({ ...base, key: `report:${item.id}`, rule: 'report', bucket: 'new', what: 'Task finished', detail: item.task?.report?.summary || 'Claude finished the task, check it', primary: open('Open', href) })]
    return [rowOf({ ...base, key: `answer:${item.id}`, rule: 'answer', bucket: 'new', what: 'Claude answered', detail: upperFirst(note ?? STEP_LABEL[item.step.name]), was: upperFirst(note ?? STEP_LABEL_THEN[item.step.name] ?? STEP_LABEL[item.step.name]), replies: item.step.finishedAt, primary: open('Open', href) })]
  })

const alertItemRows = (item: WorkFact, base: Pick<Draft, 'item' | 'name' | 'project' | 'since' | 'deskKey' | 'subject'>, href: string): HoldingRow[] => {
  if (item.fix?.verdict === 'failed') return [rowOf({ ...base, key: `step:${item.id}`, rule: 'failed-step', bucket: 'blocked', what: 'The fix failed', subject: base.name, detail: item.fix.summary, tone: 'stopped', primary: open('Open', href) })]
  if (item.step?.name === 'resolve-reply' && item.step.status === 'done' && !item.replySentAt) return [rowOf({ ...base, key: `go:${item.id}`, rule: 'decision', bucket: 'blocked', what: 'Reply to send', subject: base.name, detail: 'Claude drafted the reply that it is fixed', effort: '~2 min', primary: open('Open', href) })]
  if (!item.alert || investigationState({ ...item, running: false }).tone !== 'you') return []
  const sure = { sure: 'Claude is sure', likely: 'probably right', unsure: 'not sure' }[item.alert.confidence]
  return [rowOf({ ...base, key: `alert:${item.id}`, rule: 'alert', bucket: 'blocked', what: 'Claude looked into it', subject: base.name, detail: `${item.alert.summary} · ${sure}`, was: `${item.alert.summary} · ${{ sure: 'confident', likely: 'likely', unsure: 'not sure' }[item.alert.confidence]}`, effort: '~5 min', primary: open('Choose what to do', href) })]
}

/* ---------- bugs, jobs and what they leave behind ---------- */

const fromCandidate = (candidate: DeskCandidate, extra: Pick<Draft, 'key' | 'item' | 'rule' | 'bucket' | 'what'> & Partial<Draft>): HoldingRow =>
  rowOf({ name: candidate.title, subject: candidate.title, detail: upperFirst(candidate.note), since: candidate.at, project: candidate.project, deskKey: candidate.key, signature: sigOf(candidate), primary: open('Open', candidate.href), ...extra })

const isBugJob = (job: Job) => TICKET_BUG_KINDS.has(job.kind)
const CHECK_COULD_NOT_RUN = 'Check on demo could not run'
const CLOSED = new Set(['completed', 'canceled'])
const closedTickets = (projects: InboxFacts['projects']) => new Set(projects.flatMap((project) => project.tickets).filter((ticket) => CLOSED.has(ticket.stateType)).map((ticket) => ticket.id))

// A run tried again keeps its place in the list, so when it ran says which run is the later one.
const ranAt = (job: Job) => (job.state === 'queued' || job.state === 'running' ? Number.POSITIVE_INFINITY : Date.parse(job.finishedAt ?? job.startedAt ?? job.createdAt) || 0)

const latestJobs = (jobs: readonly Job[]): Job[] => {
  const latest = new Map<string, Job>()
  const byRun = jobs.map((job, index) => ({ job, index })).sort((left, right) => ranAt(left.job) - ranAt(right.job) || left.index - right.index)
  for (const { job } of byRun) latest.set(isBugJob(job) ? `${job.ticket}|bug|${laneOf(job)}` : `${job.ticket}|${job.kind}|${job.subject}`, job)
  return [...latest.values()].filter((job) => job.kind !== 'chat' || job.state === 'failed')
}

const AREA: Record<string, string> = { backend: 'backend', frontend: 'frontend' }
const text = (value: unknown) => (typeof value === 'string' ? value : '')

const bugJobRow = (context: Context, job: Job): HoldingRow[] => {
  const { facts, ids } = context
  const ticket = laneOf(job)
  const known = facts.bugs.find((bug) => bug.ticket === ticket)
  const title = known?.title || context.places.nameOf(ticket)
  const base = {
    item: ids.ofTicket(ticket),
    project: job.ticket,
    name: title,
    subject: title || ticket,
    since: job.finishedAt ?? job.createdAt,
    bucket: 'blocked' as const,
    primary: open('Open', ticketBugHref(job.ticket, ticket)),
    deskKey: `tbug:${ticket}`,
  }
  const seen = ask('Seen', 'POST', '/api/agents/seen', { id: job.id })
  const said = (...parts: string[]) => parts.filter(Boolean).join(' · ')
  // Marks kept from before the title moved out of the detail still fit.
  const signed = (...parts: string[]) => `${oneLine(said(title, ...parts))}|${orNull(base.since) ?? ''}`
  // The check on demo decides whether the bug may close; once it is closed a check that did not run has nothing left to decide.
  if (job.kind === 'verify' && job.result?.fixed !== false && closedTickets(facts.projects).has(ticket)) return []
  if (job.state === 'failed') return [rowOf({ ...base, key: `job:${job.id}`, rule: 'failed-step', what: 'Claude could not finish', detail: `${JOB_TITLE[job.kind]}: ${failureLine(job.answer)}`, was: `${JOB_TITLE_THEN[job.kind] ?? JOB_TITLE[job.kind]}: ${failureLine(job.answer)}`, tone: 'stopped', secondary: [ask('Try again', 'POST', '/api/agents/retry', { id: job.id }), seen] })]
  if (job.kind === 'verify') {
    const tries = failedChecksOf(ticket, facts.jobs.filter((other) => other.ticket === job.ticket))
    const failed = job.result?.fixed === false
    const again = refixRequest(job)
    const canFix = failed && !known?.held && tries < FIX_TRIES
    const [way, ...otherWays] = failed ? (facts.proposals?.find((proposal) => proposal.project === job.ticket && proposal.afterCheck?.subject === ticket)?.afterCheck?.ways ?? []) : []
    return [
      rowOf({
        ...base,
        key: `check:${job.id}`,
        rule: 'failed-check',
        what: failed ? 'Check on demo failed' : CHECK_COULD_NOT_RUN,
        detail: said(text(job.result?.detail), failed && tries >= FIX_TRIES ? `${tries} tries failed` : ''),
        signature: signed(text(job.result?.detail), failed && tries >= FIX_TRIES ? `${tries} tries failed` : ''),
        tone: 'stopped',
        ...(way ? { primary: way, secondary: [...otherWays, base.primary, seen] } : canFix ? { primary: ask(`Fix again (try ${tries + 1} of ${FIX_TRIES})`, 'POST', jobsPath(job.ticket), { kind: again.kind, subject: again.subject, input: again.input }, base.primary.href), secondary: [base.primary, seen] } : { secondary: [seen] }),
      }),
    ]
  }
  if (job.kind === 'investigate') {
    const area = AREA[text(job.result?.area)] ?? 'not clear if backend or frontend'
    return [rowOf({ ...base, key: `decide:${job.id}`, rule: 'decision', what: 'Claude is not sure', detail: upperFirst(said(area, text(job.result?.summary))), signature: signed(AREA[text(job.result?.area)] ?? 'area unclear', text(job.result?.summary)), why: 'Claude is not sure of the cause, so it did not guess a fix', effort: '~5 min', primary: open('Open', base.primary.href ?? ''), secondary: [seen] })]
  }
  if (job.kind === 'handover') return [rowOf({ ...base, key: `job:${job.id}`, rule: 'failed-step', what: 'Not handed over', detail: text(job.result?.detail) || jobSummary(job), tone: 'stopped', secondary: [seen] })]
  return /\/pull\/\d+/.test(text(job.result?.prUrl)) ? [] : [rowOf({ ...base, key: `job:${job.id}`, rule: 'failed-step', what: 'Claude wrote no fix', detail: jobSummary(job), tone: 'stopped', secondary: [seen] })]
}

// A run on the bug after the build, such as its check on demo, means the build got its change out even if its answer could not be read.
const movedOnSince = (jobs: readonly Job[], build: Job) => jobs.some((other) => isBugJob(other) && other.ticket === build.ticket && laneOf(other) === build.subject && ranAt(other) > ranAt(build))

const otherJobRow = (context: Context, job: Job): HoldingRow[] => {
  const project = job.ticket
  const seen = ask('Seen', 'POST', '/api/agents/seen', { id: job.id })
  // The server tries again only a run that failed.
  const retry = job.state === 'failed' ? [ask('Try again', 'POST', '/api/agents/retry', { id: job.id })] : []
  const base = { key: `job:${job.id}`, item: context.ids.ofTicket(project), project, name: JOB_TITLE[job.kind], subject: nameIn(context, project), detail: jobSummary(job), since: job.finishedAt ?? job.createdAt, primary: open('Open', `?agent=${encodeURIComponent(job.id)}`), secondary: [seen] }
  if (job.state === 'failed' || !job.result) {
    // The improvement's own row says so already.
    if (job.kind === 'research' || job.kind === 'build') return []
    if (job.kind === 'implement' && job.state !== 'failed' && movedOnSince(context.facts.jobs, job)) return []
    return [rowOf({ ...base, rule: 'failed-step', bucket: 'blocked', what: 'Claude could not finish', detail: `${JOB_TITLE[job.kind]}: ${job.state === 'failed' ? failureLine(job.answer) : 'the app could not read its answer'}`, was: `${JOB_TITLE_THEN[job.kind] ?? JOB_TITLE[job.kind]}: ${job.state === 'failed' ? failureLine(job.answer) : 'its answer could not be read'}`, tone: 'stopped', secondary: [...retry, seen] })]
  }
  if (job.kind === 'monitor') {
    const needs = Array.isArray(job.result.needs) ? job.result.needs.map(text).filter(Boolean) : []
    const detail = needs.length > 0 ? `${needs[0]}${needs.length > 1 ? ` · and ${needs.length - 1} more` : ''}` : base.detail
    // A healthy feature can still have a loose end. That is worth knowing, but nothing waits on it.
    return text(job.result.verdict) === 'needs you'
      ? [rowOf({ ...base, rule: 'failed-check', bucket: 'blocked', what: 'The check in production needs you', detail, why: 'the check in production found something' })]
      : [rowOf({ ...base, rule: 'report', bucket: 'new', what: 'Checked in production · all is well', detail })]
  }
  if (job.kind === 'replies') return [rowOf({ ...base, rule: 'wait-over', bucket: 'blocked', what: 'Somebody asks you back', primary: open('Open', projectHref(project)) })]
  if (job.kind === 'implement') return /\/pull\/\d+/.test(text(job.result.prUrl)) ? [] : [rowOf({ ...base, rule: 'failed-step', bucket: 'blocked', what: 'Claude opened no pull request', tone: 'stopped' })]
  if (job.kind === 'devtest') return [rowOf({ ...base, rule: 'report', bucket: 'new', what: 'The test on demo is done' })]
  if (job.kind === 'done-report' || job.kind === 'spec-sync') return [rowOf({ ...base, rule: 'report', bucket: 'new', what: JOB_TITLE[job.kind] })]
  return []
}

const jobRows = (context: Context): HoldingRow[] => {
  const finished = new Set(context.facts.projects.filter(isFinished).map((project) => project.ticket))
  return latestJobs(context.facts.jobs)
    .filter((job) => needsYou(job) && (job.kind === 'monitor' || !finished.has(job.ticket)))
    .flatMap((job) => (isBugJob(job) ? bugJobRow(context, job) : otherJobRow(context, job)))
}

// Once the bug has runs of its own, its own rows speak for it.
const reopenedNow = (facts: InboxFacts) => (facts.reopened ?? []).filter((item) => item.isBug && !facts.jobs.some((job) => isBugJob(job) && laneOf(job) === item.by))

const newBugRows = (context: Context, taken: ReadonlySet<string>): HoldingRow[] => {
  const { facts, ids } = context
  // The row that asks about the closed feature speaks for these, and so does your Ignore.
  const spokenFor = new Set([...(facts.reopenAsks ?? []).flatMap((asked) => asked.by), ...(facts.ignoredBugs ?? [])])
  const first = new Map<string, InboxFacts['bugs'][number]>()
  for (const bug of facts.bugs) if (bug.isNew && (!first.has(bug.ticket) || ids.items.get(ids.ofTicket(bug.ticket))?.project === bug.project)) first.set(bug.ticket, bug)
  return [...first.values()].flatMap((bug): HoldingRow[] => {
    const item = ids.ofTicket(bug.ticket)
    if (taken.has(item) || spokenFor.has(bug.ticket) || reopenedNow(facts).some((feature) => feature.by === bug.ticket)) return []
    const mine = facts.jobs.filter((job) => isBugJob(job) && laneOf(job) === bug.ticket)
    const working = mine.findLast((job) => job.state === 'queued' || job.state === 'running')
    const finding = mine.findLast((job) => job.kind === 'investigate' && job.state === 'done' && job.result !== null)
    const openFix = bug.prs.find((number) => [...context.prs.values()].some(({ pr }) => pr.number === number && pr.state === 'open'))
    const found = finding ? `Claude looked into it: ${AREA[text(finding.result?.area)] ?? 'not clear if backend or frontend'}, ${finding.result?.sure === true ? 'sure of the cause' : 'not sure of the cause'}` : ''
    const next = openFix ? `a fix is open in #${openFix}` : working ? (working.kind === 'fix' ? 'Claude is fixing it' : 'Claude looks into it') : finding ? 'Claude has a suggestion' : 'nobody looked into it yet'
    return [rowOf({ key: `bug:${bug.ticket}`, item, rule: 'new-bug', bucket: 'new', what: 'New bug', subject: bug.title || bug.ticket, name: bug.title, project: bug.project, detail: upperFirst([found, next].filter(Boolean).join(' · ')), since: bug.firstSeenAt, tone: working && !finding ? 'moving' : 'you', why: `${bug.ticket} was added under ${sayNamed({ id: bug.project, name: context.places.nameOf(bug.project) })}`, primary: open('Open', ticketBugHref(bug.project, bug.ticket)), signature: `${bug.ticket}|${bug.firstSeenAt ?? ''}`, deskKey: `tbug:${bug.ticket}` })]
  })
}

const devtestBugRows = (context: Context): HoldingRow[] => {
  const { facts, ids } = context
  const finished = new Set(facts.projects.filter(isFinished).map((project) => project.ticket))
  return bugCandidates([...facts.jobs], finished)
    .filter((candidate) => candidate.state === 'you')
    .map((candidate) => {
      const [, job, index] = /^bug:(.+)\.(\d+)$/.exec(candidate.key) ?? []
      const item = ids.resolve(`bug:dt:${job}:${index}`)
      const extra = { key: `dt:${job}:${index}`, item, replies: candidate.at }
      if (candidate.note === 'the ticket failed') return fromCandidate(candidate, { ...extra, rule: 'failed-step', bucket: 'blocked', what: 'The ticket was not created', tone: 'stopped' })
      if (candidate.note === 'answer ready') return fromCandidate(candidate, { ...extra, rule: 'answer', bucket: 'new', what: 'Claude answered' })
      return fromCandidate(candidate, { ...extra, rule: 'new-bug', bucket: 'new', what: 'New bug from the test on demo', detail: 'A ticket, or not a bug?', why: 'the test on demo found it and it has no ticket yet' })
    })
}

const slackAlertRows = (context: Context): HoldingRow[] => {
  const links = new Set(context.facts.work.flatMap((item) => item.links.map((link) => alertId(link.url) ?? link.url)))
  return context.facts.alerts
    .filter((alert) => !alert.handled && !links.has(alertId(alert.link) ?? alert.link))
    .map((alert) => {
      const id = alertId(alert.link)
      return rowOf({ key: `slack:${id ?? alert.link}`, item: id ? context.ids.resolve(id) : `bug:alert:${alert.link}`, rule: 'new-bug', bucket: 'new', what: 'New bug from Slack', subject: alert.title, name: alert.title, detail: `${alert.channel} · no ticket yet · nobody looked into it yet`, was: `${alert.channel} · no ticket yet · not investigated yet`, since: alert.at, why: `it was posted in ${alert.channel}`, escalation: alert.escalation, primary: open('Open', id ? `?item=${encodeURIComponent(context.ids.resolve(id))}` : '?start=1&tab=alerts'), secondary: [ask('Look into it', 'POST', '/api/work/investigate', { link: alert.link, title: alert.title })] })
    })
}

const improvementRows = (context: Context): HoldingRow[] => {
  const { facts, ids, prs } = context
  return facts.projects
    .filter((project) => !isFinished(project))
    .flatMap(({ ticket }) => improvementCandidates(ticket, [...(facts.improvements[ticket] ?? [])], facts.jobs.filter((job) => job.ticket === ticket)))
    .filter((candidate) => candidate.state === 'you' && !(candidate.coveredBy && prs.has(candidate.coveredBy.toLowerCase())))
    .map((candidate) => {
      const item = ids.resolve(taskId(candidate.project, candidate.key.split(':').pop() ?? ''))
      const extra = { key: candidate.key, item }
      return candidate.note === 'the last run failed'
        ? fromCandidate(candidate, { ...extra, rule: 'failed-step', bucket: 'blocked', what: 'Claude could not finish', tone: 'stopped' })
        : fromCandidate(candidate, { ...extra, rule: 'improvement', bucket: 'new', what: candidate.note === 'new from Slack' ? 'Request for an improvement' : 'Improvement' })
    })
}

/* ---------- conversations, waits and sessions ---------- */

const conversationRows = (context: Context): HoldingRow[] =>
  context.facts.conversations.flatMap((conversation): HoldingRow[] => {
    const candidate = orchestratorCandidate({ ...conversation, messages: [...conversation.messages] })
    const last = conversation.messages.at(-1)
    if (!candidate || candidate.state !== 'you' || !last) return []
    const proposed = (last.actions ?? []).filter((action) => action.status === 'proposed')
    const base = { item: context.ids.ofTicket(conversation.ticket), subject: nameIn(context, conversation.ticket), detail: last.text, replies: last.at }
    const words = proposed.length > 0 ? proposalWords(proposed, context.places.nameOf) : null
    if (words)
      return [fromCandidate(candidate, { ...base, key: `actions:${conversation.ticket}`, rule: 'proposal', bucket: 'blocked', what: 'Claude asks you', name: words.title, subject: words.title, detail: words.detail, why: 'Claude wants to change something, and waits for your click', signature: `${sigOf(candidate)}|${proposed.length}` })]
    if (last.failed) return [fromCandidate(candidate, { ...base, key: `lead:${conversation.ticket}`, rule: 'failed-step', bucket: 'blocked', what: 'Claude could not answer', tone: 'stopped' })]
    return [fromCandidate(candidate, { ...base, key: `lead:${conversation.ticket}`, rule: 'answer', bucket: 'new', what: 'Claude answered' })]
  })

const questionRows = (context: Context): HoldingRow[] =>
  context.facts.conversations.flatMap(({ ticket: project, questions = [] }) =>
    questions
      .filter((question) => question.state === 'open')
      .map((question) => {
        const item = context.ids.ofTicket(question.ticket)
        const href = `?item=${encodeURIComponent(item)}`
        const options = question.options.map((option) => ask(`${option.key}${option.key === question.recommended ? ', recommended' : ''}`, 'POST', `/api/orchestrator/question?ticket=${encodeURIComponent(project)}`, { id: question.id, choice: option.key }, href))
        return rowOf({ key: `question:${question.id}`, item, project, rule: 'question', bucket: 'blocked', what: 'Question from Claude', subject: nameIn(context, question.ticket), name: question.text, detail: question.text, since: question.askedAt, why: 'Claude asked you to decide and waits for your answer', effort: '~1 min answer', primary: open('Answer', `${href}&show=question`), secondary: options, signature: `${question.id}|${question.lastAskedAt}` })
      }),
  )

const waitRows = (context: Context): HoldingRow[] =>
  waitCandidates(context.facts.waits, new Date(context.now)).map((candidate) => {
    const wait = context.facts.waits.find((entry) => entry.ticket === candidate.project) as Wait
    const what = wait.state === 'answered' ? `${wait.reply?.who ?? 'Someone'} ${wait.reply?.label === 'comment' ? 'commented' : 'replied'}` : 'No answer yet'
    return rowOf({ key: `wait:${wait.ticket}`, item: context.ids.ofTicket(wait.ticket), project: wait.ticket, rule: 'wait-over', bucket: 'blocked', what, subject: nameIn(context, wait.ticket), name: wait.reason, detail: wait.state === 'answered' ? `${wait.reason} · "${wait.reply?.text ?? ''}"` : candidate.note, since: candidate.at, why: wait.state === 'answered' ? 'someone answered what you waited for' : 'nobody answered in time', replies: wait.reply?.at ?? null, primary: open('Open', projectHref(wait.ticket)) })
  })

const SLICE_IN_NAME = /(?:^|[-_])(s\d+[a-z]?)(?:[-_]|$)/i

const sessionRows = (context: Context): HoldingRow[] =>
  context.facts.sessions
    .filter((session) => session.needsYou)
    .map((session) => {
      const name = session.id.split(':').slice(2).join(':')
      const ticket = session.ticket || null
      const owner = context.facts.work.find((item) => !item.archived && item.ticket === ticket && item.slices.length > 0)
      const slice = owner?.slices.find((entry) => entry.id.toLowerCase() === SLICE_IN_NAME.exec(name)?.[1].toLowerCase())
      const held = owner && slice ? dependentsOf(owner.slices, slice.id).map((id) => sliceKey(owner, id)) : []
      const waiting = held.length
      const where = [slice && ticket ? `${sliceWord(slice.id)} of ${nameIn(context, ticket)}` : name, 'on', session.machineName].join(' ')
      const said = session.subject && session.subject !== name ? session.subject : ''
      return rowOf({ key: session.id, item: ticket ? context.ids.ofTicket(ticket) : session.id, project: ticket, rule: 'session', bucket: 'blocked', what: 'Claude waits in a terminal', subject: where, name: slice?.title ?? name, detail: said ? `"${said}"` : 'It stopped to ask you something', since: session.startedAt, blocks: waiting, holds: held, blocksText: waiting > 0 ? `blocks ${plural(waiting, 'part')}` : null, effort: '~2 min answer', primary: open('Answer', owner ? `?work=${owner.id}` : session.href) })
    })

/* ---------- the app itself ---------- */

const appRows = (context: Context): HoldingRow[] => {
  const { facts, now } = context
  const WORDS = { login: 'needs you to log in again', rebooting: 'does not start again', unreachable: 'does not answer' }
  return [
    ...facts.machines.flatMap((machine): HoldingRow[] =>
      machine.state === 'ok'
        ? []
        : [rowOf({ key: `machine:${machine.id}`, item: `machine:${machine.id}`, rule: 'machine', bucket: 'blocked', what: `${machine.name} ${WORDS[machine.state]}`, subject: '', name: machine.name, detail: machine.detail || 'Its work waits until it answers', since: machine.since, blocks: machine.waiting, blocksText: machine.waiting > 0 ? `blocks ${plural(machine.waiting, 'item')}` : null, tone: 'stopped', signature: machine.state, primary: ask('Check again', 'POST', '/api/inbox/refresh', {}), secondary: [...(machine.waiting > 0 ? [open('Move to another machine…', `?at=settings&section=machines&move=machine:${machine.id}`)] : []), open('Open', '?at=settings&section=machines')] })],
    ),
    ...[...new Map((facts.vpnDown ?? []).map((down) => [down.id, down])).values()].map((down) =>
      rowOf({ key: `vpn:${down.id}`, item: `machine:${down.id}`, rule: 'machine', bucket: 'blocked', what: `${down.name} cannot reach the database: the VPN is off`, subject: '', name: down.name, detail: `${vpnHint(down.name)}. Meanwhile work that needs the database goes to other machines.`, since: down.since, tone: 'stopped', signature: down.since, primary: open('Open', '?at=settings&section=machines') }),
    ),
    ...missedTimers(facts.timers, now).map((timer) => rowOf({ key: `timer:${timer.name}`, item: `timer:${timer.name}`, rule: 'timer', bucket: 'blocked', what: missedText(timer), subject: '', name: timer.label, detail: 'Restart the app on its machine if this stays. Details has the last error.', since: timer.since, tone: 'stopped', signature: timer.since, primary: open('Details', '?agents=1') })),
    ...facts.unreachable.map((source) =>
      rowOf({ key: `source:${source.source}`, item: `source:${source.source}`, rule: 'unreachable', bucket: 'blocked', what: `${source.source} could not be read`, subject: '', name: source.source, detail: source.detail, since: source.since, tone: 'stopped', signature: 'down', primary: source.retry ?? ask('Try again', 'POST', '/api/inbox/refresh', {}) }),
    ),
    ...(facts.toolNotes.length > 0
      ? [rowOf({ key: 'tool-notes', item: 'tool-notes', rule: 'tool-notes', bucket: 'new', what: plural(facts.toolNotes.length, 'new note'), subject: 'about this app', name: 'Notes about this app', detail: facts.toolNotes[0].text, since: facts.toolNotes[0].createdAt, primary: open('Open', '?improve=1'), signature: facts.toolNotes.map((note) => note.createdAt).join() })]
      : []),
  ]
}

const laterSteps = (context: Context): HoldingRow[] => {
  const { facts } = context
  return [
    ...(facts.proposals ?? []).filter((proposal) => !proposal.afterCheck).map((proposal) =>
      rowOf({ key: `ask:${proposal.id}`, item: proposal.item, project: proposal.project, rule: 'proposal', bucket: 'blocked', what: 'Autopilot asks', subject: namedTitle(proposal.title, context.places.nameOf), name: namedTitle(proposal.title, context.places.nameOf), detail: proposal.detail, since: proposal.at, blocks: proposal.blocks, why: `“${proposal.policy}” is set to Ask me`, effort: '~1 min', primary: proposal.yes, secondary: [proposal.no, proposal.always].filter((action) => action !== undefined), signature: proposal.id }),
    ),
    ...(facts.foldAudit
      ? [rowOf({ key: `fold:${prId(facts.foldAudit.repo, facts.foldAudit.number)}`, item: prId(facts.foldAudit.repo, facts.foldAudit.number), pr: facts.foldAudit, rule: 'fold-audit', bucket: 'new', what: 'Check one folded step', detail: `The app folded it because no logic changed. Is that right? · “${facts.foldAudit.step}”`, was: `Picked at random from today's folded steps · "${facts.foldAudit.step}"`, since: facts.foldAudit.at, effort: '~1 min', primary: facts.foldAudit.check })]
      : []),
    ...(facts.ruleProposals ?? []).map((rule) =>
      rowOf({ key: `rule:${rule.id}`, item: `rule:${rule.id}`, rule: 'make-a-rule', bucket: 'new', what: 'Make it a rule?', subject: '', name: rule.wish, detail: `You asked ${rule.times} times for "${rule.wish}" · ${rule.prs.map((number) => `#${number}`).join(', ')}`, since: rule.at, primary: rule.yes, secondary: [rule.no], signature: rule.id }),
    ),
    ...reopenedNow(facts).map((item) => rowOf({ key: `reopened:${item.ticket}:${item.by}`, item: context.ids.ofTicket(item.ticket), project: item.ticket, rule: 'reopened', bucket: 'blocked', what: 'Reopened', subject: item.title || item.ticket, name: item.title, detail: item.detail, since: item.at, tone: 'stopped', primary: open('Open', `?item=${encodeURIComponent(featureId(item.ticket))}`), signature: item.by })),
    ...(facts.reopenAsks ?? []).map((asked) => {
      const answer = (label: string, what: string) => ask(label, 'POST', '/api/reopened/answer', { ticket: asked.ticket, by: asked.by, answer: what })
      return rowOf({ key: `reopen-ask:${asked.ticket}`, item: context.ids.ofTicket(asked.ticket), project: asked.ticket, rule: 'reopen-ask', bucket: 'blocked', what: asked.check ? 'The check in production found something' : 'New bug on a closed feature', subject: asked.title || asked.ticket, name: asked.title, detail: asked.detail, since: asked.at, effort: '~1 min', primary: answer('Reopen', 'reopen'), secondary: [answer('Ignore', 'ignore'), open('Open', asked.check ? `?agent=${encodeURIComponent(asked.check)}` : `?item=${encodeURIComponent(`bug:${asked.by[0]}`)}`)], signature: asked.by.join() })
    }),
  ]
}

// The next step of an item that no other row speaks for, such as closing it once everything is merged.
const nextStepRows = (context: Context, rows: readonly InboxRow[]): HoldingRow[] => {
  const spoken = new Set(rows.map((row) => row.item))
  return (context.facts.nextSteps ?? [])
    .filter((step) => ![step.item, ...step.aliases].some((id) => spoken.has(id)))
    .map((step) => rowOf({ key: `next:${step.item}`, item: step.item, project: step.project, rule: 'next-step', bucket: 'new', what: step.what, subject: step.title, name: step.title, detail: step.detail, since: step.at, primary: open('Open', `?item=${encodeURIComponent(step.item)}`), signature: `${step.what}|${wordsThen(step.detail)}` }))
}

/* ---------- all of it ---------- */

// Work you parked with a Wait is quiet until the answer comes, except what has already stopped.
const SPEAKS_WHILE_WAITING = new Set<InboxRule>(['merge-stopped', 'session', 'wait-over', 'machine', 'timer', 'unreachable', 'reopened', 'reopen-ask'])

const age = (row: InboxRow) => (row.since ? Date.parse(row.since) : Number.MAX_SAFE_INTEGER)
// Rows that hold up as much as each other go in the order the rule lists them, so a week-old failed run never sits above a question from today.
const RULE_ORDER: readonly InboxRule[] = ['machine', 'timer', 'unreachable', 'merge-stopped', 'merge-waits', 'changed', 'question', 'replies', 'update-stopped', 'decision', 'session', 'proposal', 'alert', 'review', 'changes-requested', 'wait-over', 'failed-check', 'reopen-ask', 'reopened', 'failed-step']
const rank = (row: InboxRow) => (RULE_ORDER.includes(row.rule) ? RULE_ORDER.indexOf(row.rule) : RULE_ORDER.length)
const mostBlockingFirst = (left: InboxRow, right: InboxRow) => right.blocks - left.blocks || rank(left) - rank(right) || age(left) - age(right) || left.key.localeCompare(right.key)

// A run that failed or could not start is news, not something only you can unblock.
const isFailedRun = (row: InboxRow) => row.rule === 'failed-step' || row.what === CHECK_COULD_NOT_RUN

export const inboxRows = (facts: InboxFacts): HoldingRow[] => {
  const prs = prPlacesOf(facts)
  const context: Context = { facts, now: Date.parse(facts.now), ids: idsOfFacts(facts), graph: stackGraph([...prs.values()].map(({ pr }) => pr)), prs, waitingSlices: waitingSlicesOf(facts), places: placesOf(facts.projects, moreTicketsOf(facts)) }
  const queue = queueRows(context)
  const jobs = jobRows(context)
  const told = [
    ...queue.rows,
    ...prRows(context, queue.taken),
    ...teamRows(context),
    ...workRows(context),
    ...jobs,
    ...newBugRows(context, new Set(jobs.map((row) => row.item))),
    ...devtestBugRows(context),
    ...slackAlertRows(context),
    ...improvementRows(context),
    ...conversationRows(context),
    ...questionRows(context),
    ...waitRows(context),
    ...sessionRows(context),
    ...appRows(context),
    ...laterSteps(context),
  ]
  const rows = [...told, ...nextStepRows(context, told)]
  const isLive = (row: InboxRow) => row.pr === null || mayAsk(row.rule, prs.get(row.pr.id)?.pr.state)
  const ofDone = afterDone(new Set(facts.doneItems ?? []))
  return [...new Map(rows.filter(isLive).flatMap(ofDone).map((row) => [row.key, row])).values()]
    .map(inPlace(context.places, teamsOf(facts.projects)))
    .map((row) => (isFailedRun(row) ? { ...row, bucket: 'new' as const } : row))
    .sort(mostBlockingFirst)
}

// How many things each project holds back, each counted once.
const heldBack = (rows: readonly InboxRow[], holdsOf: ReadonlyMap<string, readonly string[]>): Record<string, number> => {
  const held = new Map<string, Set<string>>()
  for (const { key, project } of rows) {
    const ids = holdsOf.get(key) ?? []
    if (project !== null && ids.length > 0) held.set(project, new Set([...(held.get(project) ?? []), ...ids]))
  }
  return Object.fromEntries([...held].map(([project, ids]) => [project, ids.size]))
}

export const inboxOf = (facts: InboxFacts): Inbox => {
  // A project you wait on can itself be a sub-ticket: its rows carry the name of the project above it.
  const parked = facts.projects.filter((project) => facts.waits.some((wait) => wait.state === 'waiting' && wait.ticket === project.ticket))
  const parkedPrs = new Set(parked.flatMap((project) => project.prs.map((pr) => prId(pr.repo, pr.number))))
  const parkedTickets = new Set(parked.flatMap((project) => project.tickets.map((ticket) => ticket.id)))
  const isUnderParked = (row: InboxRow) => (row.pr ? parkedPrs.has(row.pr.id) : row.place.sub !== null && parkedTickets.has(row.place.sub.id))
  const isParked = (row: InboxRow) => !SPEAKS_WHILE_WAITING.has(row.rule) && (isUnderParked(row) || hiddenByWait(facts.waits, { project: row.project ?? '', code: row.place.sub?.id ?? '', title: row.name }))
  const all = inboxRows(facts)
  const holdsOf = new Map(all.map((row) => [row.key, row.holds]))
  const { shown, snoozed, muted } = splitRows(all.map(({ holds: _holds, ...row }) => row), facts.marks, Date.parse(facts.now))
  const here = shown.filter((row) => !isParked(row))
  const blocked = here.filter((row) => row.bucket === 'blocked')
  return { blocked, fresh: here.filter((row) => row.bucket === 'new'), later: { snoozed, muted, waiting: shown.filter(isParked) }, count: blocked.length, holds: heldBack(here, holdsOf) }
}

export { featureId }
