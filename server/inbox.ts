import path from 'node:path'
import { carryDeskMarks, type InboxMarkError as MarkError, InboxMarkError, type MarkAction, type MarkRequest, readMarks, withMark } from '../src/factory/inboxMarks.ts'
import { type InboxFacts, inboxOf, inboxRows, moreTicketsOf, strangeTickets, type InboxView, noFacts, type SourceFact } from '../src/factory/inbox.ts'
import { type MoreTickets, type TicketFamily, teamsOf, ticketNamed } from '../src/factory/projectOf.ts'
import type { MutedSubject } from '../src/factory/inboxTypes.ts'
import { queueToShow } from '../src/factory/inbox/stillReading.ts'
import { workOnMachines } from '../src/factory/placements.ts'
import { plainSshReason } from '../src/lib/machineHealth.ts'
import { prId } from '../src/factory/ids.ts'
import { type ReviewFact, reviewFact } from '../src/factory/reviewFact.ts'
import { type OpenPr, openPrsOf } from '../src/hub/openPrs.ts'
import { ASKED, MINE, reviewRequests, type SearchedPr, teamWords } from '../src/factory/teamWords.ts'
import { type HubPr, type HubProject, type Hub, ownStatus, prLink, withParentsAndStatus } from '../src/hub/hub.ts'
import { isFinished } from '../src/hub/hubFold.ts'
import { DESK_TOPICS } from '../src/lib/topics.ts'
import { keepLoadedProjects } from '../src/hub/keepLoaded.ts'
import { newNotes, noteKey } from '../src/hub/improve.ts'
import type { ReviewState } from '../src/review/types.ts'
import { loadAutomations } from './automation.ts'
import { autopilotFacts } from './autopilotRun.ts'
import { activeRuns, currentRun } from './claude.ts'
import { answersInPlace, runEnd, runName } from '../src/factory/runText.ts'
import { SESSION_IN_USE } from '../src/review/sendReview.ts'
import { gatherDesk, readDeskMarks } from './desk.ts'
import { events } from './events.ts'
import { herdrAgents } from './herdrAgents.ts'
import { fingerprintOf, githubGraphql, hubNow, loadHub, readLocal, shownHub } from './hub.ts'
import { loadImprove } from './improve.ts'
import { allImprovements } from './improvements.ts'
import { createSource, type Reading } from './inboxSources.ts'
import { allJobs } from './jobs.ts'
import { allMachines, DEFAULT_MACHINE, machineStatuses, placements } from './machines.ts'
import { vpnDownNow } from './vpn.ts'
import { listMergeQueue } from './mergeQueue.ts'
import { loadOrchestrators } from './orchestrator.ts'
import { allResults, searchField, type SearchPage } from './searchPages.ts'
import { DATA_DIR, HttpError, readJson, unreadableFiles, writeJson } from './store.ts'
import { foldAuditFact } from './foldAudit.ts'
import { preReviewFacts } from './preReview.ts'
import { ruleProposalFacts } from './ruleProposals.ts'
import { timerStates } from './timers.ts'
import { readReopened } from './reopenStore.ts'
import { NO_REOPENED, openEntries, reopenAsks, reopenText } from '../src/factory/reopen.ts'
import { createFamilies } from './ticketFamilies.ts'
import { stoppedUpdates } from './updates.ts'
import { stampOf } from './topics.ts'
import { activeWaits } from './waits.ts'
import { doneItemsNow } from './items.ts'
import { listWork, loadAlerts } from './work.ts'

const FILE = path.join(DATA_DIR, 'inbox.json')
const MINUTE = 60_000
const LOOSE_PRS_FOR_MS = 30 * 24 * 60 * MINUTE
const REUSE_FACTS_MS = 1500

/* ---------- slow sources, read behind what is already known ---------- */

const hubSource = createSource<Hub>({
  name: 'the projects',
  // `loadHub` keeps its own copy for a minute; asking every time picks up a sync somebody pressed.
  everyMs: 0,
  load: async (before) => keepLoadedProjects(before, await shownHub()),
})

interface Team {
  viewer: string
  mine: SearchedPr[]
  asked: SearchedPr[]
}

const restOf = ({ query, fields }: { query: string; fields: string }) =>
  allResults<SearchedPr>(
    (pr) => prId(pr.repository.nameWithOwner, pr.number),
    async (after) => (await githubGraphql<{ search: SearchPage<SearchedPr> }>(`query { ${searchField(query, fields, after)} }`)).search,
  )
const allMine = restOf(MINE)
const allAsked = restOf(ASKED)

const teamSource = createSource<Team>({
  name: 'GitHub',
  everyMs: MINUTE,
  load: async () => {
    const data = await githubGraphql<{ viewer: { login: string }; mine: SearchPage<SearchedPr>; asked: SearchPage<SearchedPr> }>(`query { viewer { login } mine: ${searchField(MINE.query, MINE.fields)} asked: ${searchField(ASKED.query, ASKED.fields)} }`)
    const [mine, asked] = await Promise.all([allMine(data.mine), allAsked(data.asked)])
    return { viewer: data.viewer.login, mine, asked }
  },
})

// The same reading as the Inbox, so the two agree and opening the page asks GitHub nothing more. What the app knows is over leaves at once.
export const loadOpenPrs = async (): Promise<{ prs: OpenPr[] }> => {
  const { value, error } = await teamSource.read()
  if (!value) throw new HttpError(502, error ?? 'GitHub did not answer yet')
  const over = new Set((hubNow()?.projects ?? []).flatMap((project) => project.prs.filter((pr) => pr.state !== 'open').map((pr) => prId(pr.repo, pr.number))))
  return { prs: openPrsOf(value.mine).filter((pr) => !over.has(prId(pr.repo, pr.number))) }
}

// Without asking GitHub: what the last reading found, for warming the pull request pages.
export const knownTeamPrs = (): { repo: string; number: number }[] => {
  const team = teamSource.peek()
  return team ? [...team.mine, ...team.asked].map((pr) => ({ repo: pr.repository.nameWithOwner, number: pr.number })) : []
}

const machineSource = createSource({ name: 'the machines', everyMs: MINUTE, load: () => machineStatuses(false) })
const sessionSource = createSource({ name: 'the herdr sessions', everyMs: 0, load: () => herdrAgents() })
const noteSource = createSource({ name: 'the notes about the app', everyMs: MINUTE, load: () => loadImprove() })

// Only names hang on it, so it is not among the sources: when Linear does not answer the ids stay, and nothing waits.
const families = createFamilies()
let strange: string[] = []
const familySource = createSource<Record<string, TicketFamily>>({ name: 'the parents of tickets', everyMs: 0, firstWaitMs: 3000, load: () => families(strange) })

const SOURCES = [hubSource, teamSource, machineSource, sessionSource, noteSource]

/* ---------- facts ---------- */

const WORDS_OF_SOURCE: Record<string, string> = { 'the projects': 'Your projects', 'the machines': 'The machines', 'the herdr sessions': 'The herdr sessions', 'the notes about the app': 'The notes about the app' }

const readingsDown = (readings: readonly (Reading<unknown> & { name: string })[]): SourceFact[] =>
  readings.flatMap((reading) => (reading.error ? [{ source: WORDS_OF_SOURCE[reading.name] ?? reading.name, detail: `${reading.error}. ${reading.value ? 'Showing what was read before' : 'Nothing could be shown from it'}`, since: reading.since }] : []))

const downSince = new Map<string, string>()

const projectsDown = (projects: readonly HubProject[]): SourceFact[] => {
  const failing = projects.filter((project) => project.error)
  const source = failing.some((project) => project.error?.includes('Linear:')) ? 'Linear' : 'GitHub'
  for (const known of [...downSince.keys()]) if (failing.length === 0 || known !== source) downSince.delete(known)
  if (failing.length === 0) return []
  const since = downSince.get(source) ?? new Date().toISOString()
  downSince.set(source, since)
  return [{ source, detail: `${failing.map((project) => (project.title === project.ticket ? project.ticket : project.title)).join(', ')}: ${failing[0].error}`, since }]
}

const reviewFileOf = (pr: { repo: string; number: number }) => path.join(DATA_DIR, `${pr.repo.replace('/', '__')}__${pr.number}.review.json`)

const readReviews = async (prs: readonly HubPr[]): Promise<Record<string, ReviewFact>> => {
  const read = await Promise.all(
    prs
      .filter((pr) => pr.state === 'open')
      .map(async (pr) => {
        const state = (await readJson(reviewFileOf(pr)).catch(() => null)) as Partial<ReviewState> | null
        return state?.cycles ? ([prId(pr.repo, pr.number), reviewFact(state)] as const) : null
      }),
  )
  return Object.fromEntries(read.filter((entry) => entry !== null))
}

// Your open PRs that belong to no project. Old ones nobody touched for a month stay out: they would bury the new ones.
const loosePrs = async (mine: readonly SearchedPr[], projects: readonly HubProject[], now: number): Promise<HubPr[]> => {
  const known = new Set(projects.flatMap((project) => project.prs.map((pr) => prId(pr.repo, pr.number))))
  const loose = mine.filter((pr) => !known.has(prId(pr.repository.nameWithOwner, pr.number)) && now - Date.parse(pr.updatedAt) < LOOSE_PRS_FOR_MS)
  const base = await Promise.all(
    loose.map(async (pr) => {
      const repo = pr.repository.nameWithOwner
      const local = await readLocal(repo, pr.number)
      const moved = local.approval !== null && local.approval.sha !== pr.headRefOid
      const fingerprint = moved ? await fingerprintOf(repo, pr.number, pr.headRefOid).catch(() => null) : null
      const row = { repo, number: pr.number, title: pr.title, url: pr.url, author: pr.author?.login ?? '', state: 'open' as const, draft: pr.isDraft, baseRef: pr.baseRefName, headRef: pr.headRefName, headSha: pr.headRefOid, additions: pr.additions, deletions: pr.deletions, mergedAt: null, tickets: [], behindParent: false, hasSession: local.hasSession }
      return { ...row, own: ownStatus(row, local, fingerprint) }
    }),
  )
  const repos = [...new Set(base.map((pr) => pr.repo))]
  return repos.flatMap((repo) => withParentsAndStatus(base.filter((pr) => pr.repo === repo), (pr) => pr.own)).map(({ own: _own, ...pr }) => pr)
}

const FAILED_RUN_FOR_MS = 3 * 24 * 60 * MINUTE

// The last run of each open PR, when it ended badly and nobody stopped it.
const failedRuns = (prs: readonly HubPr[], now: number): NonNullable<InboxFacts['failedRuns']> =>
  prs.flatMap((pr) => {
    const run = pr.state === 'open' && pr.status !== 'queued' ? currentRun(`${pr.repo}#${pr.number}`.toLowerCase()) : null
    const end = run ? runEnd(run.status, run.result) : 'ok'
    if (!run || (end !== 'failed' && end !== 'stopped-by-restart') || answersInPlace(run.kind) || SESSION_IN_USE.test(run.result ?? '') || now - Date.parse(run.finishedAt ?? run.startedAt) > FAILED_RUN_FOR_MS) return []
    return [{ repo: pr.repo, number: pr.number, what: runName(run.kind), error: (run.result ?? '').split('\n')[0].slice(0, 200), byRestart: end === 'stopped-by-restart', at: run.finishedAt }]
  })

const PR_RUN = /^([^:\s]+\/[^#\s]+#\d+)$/

const machineFacts = async (statuses: Awaited<ReturnType<typeof machineStatuses>>['statuses'], projects: readonly HubProject[], work: InboxFacts['work']): Promise<InboxFacts['machines']> => {
  const on = workOnMachines(projects, work, { ...(await placements()), usual: DEFAULT_MACHINE })
  return statuses.map((status) => {
    return { id: status.id, name: status.name, state: status.state, detail: plainSshReason(status.detail), since: status.since ?? (status.state === 'ok' ? null : firstDown(status.id, status.checkedAt)), waiting: on.get(status.id)?.length ?? 0 }
  })
}

const machineDownAt = new Map<string, string>()
const firstDown = (id: string, at: string) => {
  const known = machineDownAt.get(id) ?? at
  machineDownAt.set(id, known)
  return known
}

const brokenFiles = async (): Promise<SourceFact[]> => (await unreadableFiles()).map(({ file, reason, since }) => ({ source: `data/${file}`, detail: `The file is broken and kept as it is, so nothing from it is shown or done. ${reason}`.slice(0, 300), since }))

const isBrokenFile = (error: unknown) => error instanceof HttpError && error.message.startsWith('data/')

const gatherFacts = async (): Promise<{ facts: InboxFacts; loading: string[] }> => {
  const at = new Date()
  // One store that cannot be read must not hide the rows of the others. A broken file gets its row from the store itself.
  const missing: SourceFact[] = []
  // The marks are read after the facts; looking now puts a broken file among them.
  await readJson(FILE).catch(() => null)
  const settled = async <T>(source: string, work: Promise<T>, fallback: T): Promise<T> =>
    work.catch((error: unknown) => {
      if (!isBrokenFile(error)) {
        console.error(`[pr-review] the Inbox could not read ${source}`, error)
        if (!missing.some((known) => known.source === source)) missing.push({ source, detail: (error instanceof Error ? error.message : String(error)).slice(0, 240), since: at.toISOString() })
      }
      return fallback
    })
  const [hub, team, machines, sessions, notes, queue, work, jobs, waits, alerts, named] = await Promise.all([
    hubSource.read(),
    teamSource.read(),
    machineSource.read(),
    sessionSource.read(),
    noteSource.read(),
    settled('The merge queue', listMergeQueue(), { entries: [] }),
    settled('The work items', listWork(true), { items: [] }),
    settled('The jobs', allJobs(), []),
    settled('The waits', activeWaits(), []),
    settled('The alerts', loadAlerts(), { alerts: [], loadedAt: null, error: null, loading: false, machineName: '', warning: null, channels: { alerts: [], escalations: [] } }),
    settled('The machines', allMachines(), []),
  ])
  const autopilot = await settled('Autopilot', autopilotFacts(), {})
  const projects = hub.value?.projects ?? []
  const live = projects.filter((project) => !isFinished(project))
  const tickets = live.map((project) => project.ticket)
  const [improvements, conversations, automations] = await Promise.all([
    settled('The requests', allImprovements(), {}),
    settled('The conversations', loadOrchestrators(tickets), new Map<string, never>()),
    settled('The bugs', loadAutomations(tickets), new Map<string, never>()),
  ])
  const perProject = tickets.map((ticket) => ({ ticket, improvements: improvements[ticket] ?? [], conversation: conversations.get(ticket), automation: automations.get(ticket) }))
  const mine = team.value?.mine ?? []
  const loose = await loosePrs(hub.value ? mine : [], projects, at.getTime())
  for (const status of machines.value?.statuses ?? []) if (status.state === 'ok') machineDownAt.delete(status.id)
  const readings = [hub, team, machines, sessions, notes].map((reading, index) => ({ ...reading, name: SOURCES[index].name }))
  const teams = teamsOf(projects)
  const prTickets = Object.fromEntries(
    [
      ...[...mine, ...(team.value?.asked ?? [])].map((pr) => ({ id: prId(pr.repository.nameWithOwner, pr.number), texts: [pr.title, pr.headRefName] })),
      // A PR that just merged is in none of those lists any more, and Activity still shows it.
      ...queue.entries.map((entry) => ({ id: prId(`${entry.owner}/${entry.repo}`, entry.number), texts: [entry.title] })),
    ].flatMap(({ id, texts }) => {
      const ticket = ticketNamed(texts, teams)
      return ticket ? [[id, ticket]] : []
    }),
  )
  const namedSessions = (sessions.value ?? []).map((session) => ({ ...session, machineName: named.find((machine) => machine.id === session.machine)?.name ?? session.machine ?? '' }))
  strange = strangeTickets({ projects, work: work.items, alerts: alerts.alerts, sessions: namedSessions, waits, prTickets })
  const found = await settled('The reopened features', readReopened(), NO_REOPENED)
  const facts: InboxFacts = {
    ...noFacts(at.toISOString()),
    projects,
    loosePrs: loose,
    prSince: Object.fromEntries(mine.map((pr) => [prId(pr.repository.nameWithOwner, pr.number), pr.createdAt])),
    reviews: await readReviews([...projects.flatMap((project) => project.prs), ...loose]),
    busyPrs: new Set(activeRuns().flatMap((run) => (PR_RUN.test(run.key) ? [`pr:${run.key}`.toLowerCase()] : []))),
    queue: queueToShow(queue.entries, hub.loading),
    work: work.items,
    jobs,
    bugs: perProject.flatMap(({ ticket, automation }) =>
      (automation?.bugs ?? []).map((bug) => ({ ticket: bug.id, project: ticket, title: bug.title, firstSeenAt: bug.firstSeenAt, isNew: bug.isNew, auto: automation?.settings.auto === true, held: automation?.holds[bug.id] !== undefined, prs: projects.find((project) => project.ticket === ticket)?.tickets.find((entry) => entry.id === bug.id)?.prs ?? bug.prs })),
    ),
    alerts: alerts.alerts,
    improvements: Object.fromEntries(perProject.map(({ ticket, improvements }) => [ticket, improvements])),
    conversations: perProject.flatMap(({ conversation }) => (conversation ? [{ ticket: conversation.ticket, running: conversation.running, messages: conversation.messages, questions: conversation.questions }] : [])),
    waits,
    sessions: namedSessions,
    prTickets,
    families: strange.length > 0 ? ((await familySource.read()).value ?? {}) : {},
    reviewRequests: reviewRequests(team.value?.asked ?? []),
    ...teamWords(mine, team.value?.viewer ?? '', at.getTime()),
    toolNotes: notes.value ? newNotes(notes.value.notes, notes.value.lastReviewAt).filter((note) => notes.value?.handled[noteKey(note)] === undefined) : [],
    reopened: openEntries(found.entries).map((entry) => ({ ticket: entry.ticket, title: entry.title, by: entry.by, isBug: entry.bug !== null && entry.bug.stateType !== 'completed' && entry.bug.stateType !== 'canceled', detail: reopenText(entry, Date.now()), at: entry.at })),
    reopenAsks: reopenAsks(found.entries, at.getTime()),
    ignoredBugs: found.entries.flatMap((entry) => (entry.ignored ? [entry.by] : [])),
    failedRuns: failedRuns([...projects.flatMap((project) => project.prs), ...loose], at.getTime()),
    updatesStopped: (await settled('The stopped updates', stoppedUpdates(), [])).map((stopped) => ({ repo: stopped.repo, number: stopped.number, reason: stopped.reason, at: stopped.at, resolve: { label: 'Let Claude resolve it', kind: 'request', href: prLink(stopped), request: { method: 'POST', path: `/api/updates/resolve?ref=${encodeURIComponent(`${stopped.repo}#${stopped.number}`)}`, body: {} } } })),
    machines: await settled('The machines', machineFacts(machines.value?.statuses ?? [], projects, work.items), []),
    vpnDown: await settled('The VPN checks', vpnDownNow(), []),
    timers: timerStates(),
    preReview: await settled('The pre-reviews', preReviewFacts(projects, hub.value?.viewer ?? ''), {}),
    ...autopilot,
    foldAudit: await settled('The daily check of a folded step', foldAuditFact(), undefined),
    ruleProposals: await settled('The rule proposals', ruleProposalFacts(), undefined),
    doneItems: await settled('The items', doneItemsNow(), []),
    unreachable: [],
  }
  // Last, so a file that turned out to be broken just now is in it.
  return { facts: { ...facts, unreachable: [...readingsDown(readings), ...projectsDown(projects), ...missing, ...(await brokenFiles())] }, loading: readings.filter((reading) => reading.loading).map((reading) => reading.name) }
}

type Gathered = Awaited<ReturnType<typeof gatherFacts>>
let gathered: { at: number; stamp: number; facts: Promise<Gathered> } | null = null

// Several pages ask at the same moment; they share one reading.
const factsNow = (): Promise<Gathered> => {
  const stamp = stampOf(DESK_TOPICS)
  if (!gathered || gathered.stamp !== stamp || Date.now() - gathered.at > REUSE_FACTS_MS) {
    const reading = { at: Date.now(), stamp, facts: gatherFacts() }
    reading.facts.then(
      () => (reading.at = Date.now()),
      () => (gathered = null),
    )
    gathered = reading
  }
  return gathered.facts
}

/* ---------- marks ---------- */

let writing: Promise<unknown> = Promise.resolve()
const changeMarks = (apply: (stored: InboxFacts['marks']) => InboxFacts['marks']): Promise<InboxFacts['marks']> => {
  const next = writing.then(async () => {
    const before = readMarks(await readJson(FILE))
    const after = apply(before)
    if (after !== before) await writeJson(FILE, after)
    return after
  })
  writing = next.catch(() => undefined)
  return next
}

export const inboxSnoozes = async (): Promise<Record<string, { snoozed?: string }>> =>
  Object.fromEntries(Object.entries(readMarks(await readJson(FILE).catch(() => null)).marks).map(([key, { snoozed }]) => [key, snoozed && 'until' in snoozed ? { snoozed: snoozed.until } : {}]))

// Read once. While something cannot be reached some rows are missing, so the Desk marks are used but not yet kept.
const marksFor = async ({ facts, loading }: Gathered): Promise<InboxFacts['marks']> => {
  const stored = readMarks(await readJson(FILE).catch(() => null))
  if (stored.deskCarried) return stored
  const [{ candidates }, desk] = await Promise.all([gatherDesk(), readDeskMarks().catch(() => ({ since: facts.now, marks: {} }))])
  const carry = (before: InboxFacts['marks']) => (before.deskCarried ? before : carryDeskMarks(before, inboxRows(facts), candidates, desk, new Date()))
  return loading.length === 0 && facts.unreachable.length === 0 ? changeMarks(carry).catch(() => carry(stored)) : carry(stored)
}

export const loadInbox = async (): Promise<InboxView> => {
  const now = await factsNow()
  const inbox = inboxOf({ ...now.facts, marks: await marksFor(now) })
  if (now.loading.length === 0 && now.facts.unreachable.length === 0)
    void events.trackBlocked(inbox.blocked.map(({ key, title, item }) => ({ key, title, item }))).catch((error: unknown) => console.error('[pr-review] could not count what is blocked', error))
  return { ...inbox, at: now.facts.now, loading: now.loading }
}

const ACTIONS = new Set<MarkAction>(['clear', 'unclear', 'snooze', 'unsnooze', 'mute', 'unmute'])
const UNTIL = new Set(['time', 'change', 'replies'])
const isMarkError = (error: unknown): error is MarkError => error instanceof InboxMarkError

const requestOf = (body: Record<string, unknown>): MarkRequest => {
  const { key, action, signature, until, untilWhat } = body
  if (typeof key !== 'string' || key === '' || key.length > 400) throw new HttpError(400, 'Which row?')
  if (typeof action !== 'string' || !ACTIONS.has(action as MarkAction)) throw new HttpError(400, 'Unknown Inbox action')
  if (untilWhat !== undefined && (typeof untilWhat !== 'string' || !UNTIL.has(untilWhat))) throw new HttpError(400, 'Snooze until a time, a change or new replies')
  return { key, action: action as MarkAction, ...(typeof signature === 'string' ? { signature: signature.slice(0, 4000) } : {}), ...(typeof until === 'string' ? { until } : {}), ...(untilWhat ? { untilWhat: untilWhat as MarkRequest['untilWhat'] } : {}) }
}

export const markInbox = async (body: Record<string, unknown>): Promise<InboxView> => {
  const request = requestOf(body)
  const now = await factsNow()
  await marksFor(now)
  const row = inboxRows(now.facts).find((candidate) => candidate.key === request.key)
  // The reason went away while you looked at it, so there is nothing left to mark.
  if (!row) return loadInbox()
  await changeMarks((stored) => withMark(stored, row, request, new Date())).catch((error: unknown) => {
    throw isMarkError(error) ? new HttpError(400, error.message) : error
  })
  return loadInbox()
}

// Also the ones with nothing to show right now, which no row can bring back.
export const mutedSubjects = async (): Promise<MutedSubject[]> => {
  const [{ muted }, { later }] = await Promise.all([readJson(FILE).then(readMarks), loadInbox()])
  return Object.entries(muted)
    .map(([item, since]) => ({ item, since, name: later.muted.find((row) => row.item === item)?.name ?? null }))
    .sort((left, right) => (left.since < right.since ? 1 : -1))
}

export const unmuteSubject = async (item: unknown): Promise<MutedSubject[]> => {
  await changeMarks((stored) => ({ ...stored, muted: Object.fromEntries(Object.entries(stored.muted).filter(([known]) => known !== item)) }))
  return mutedSubjects()
}

export const refreshInbox = async (): Promise<InboxView> => {
  await Promise.all([loadHub(true).catch(() => undefined), machineStatuses(true).catch(() => undefined)])
  await Promise.all(SOURCES.map((source) => source.again()))
  gathered = null
  return loadInbox()
}

// With the projects of the hub this is all `placesOf` needs, so every page names tickets the way the Inbox does.
const loadMoreTickets = async (): Promise<MoreTickets> => moreTicketsOf((await factsNow()).facts)

export const inboxRoute = async (method: string, url: URL, body: () => Promise<Record<string, unknown>>): Promise<unknown> => {
  if (url.pathname === '/inbox' && method === 'GET') return loadInbox()
  if (url.pathname === '/inbox/places' && method === 'GET') return loadMoreTickets()
  if (url.pathname === '/inbox/mark' && method === 'POST') return markInbox(await body())
  if (url.pathname === '/inbox/refresh' && method === 'POST') return refreshInbox()
  throw new HttpError(404, 'Unknown Inbox route')
}
