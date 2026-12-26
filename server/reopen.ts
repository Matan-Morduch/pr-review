import { type ClosedFeature, ignoredNow, openEntries, type PrKey, type Reopened, reopenedBy, type SeenBug, settledBySelf, unknownPointers, waitingEntries } from '../src/factory/reopen.ts'
import { featureId } from '../src/factory/ids.ts'
import { jobSummary, needsYou } from '../src/hub/jobs.ts'
import { currentActor } from './actor.ts'
import { pollProject } from './automation.ts'
import { events } from './events.ts'
import { bugsSince, closedTimes, loadHub, ticketsNow } from './hub.ts'
import { changeMarks, itemMarks } from './items.ts'
import { allJobs, markJobSeen } from './jobs.ts'
import { archivedProjects, restoreArchived } from './projectSettings.ts'
import { changeReopened, openedByYou, readReopened } from './reopenStore.ts'
import { githubToken, HttpError } from './store.ts'
import { registerTimer } from './timers.ts'
import { change, listWork } from './work.ts'

const REPO = process.env.PR_REVIEW_DEFAULT_REPO ?? 'anchor-g/mono'
const EVERY_MS = 15 * 60_000
const LOOK_BACK_MS = 7 * 24 * 60 * 60_000
// Linear can show a ticket a little later than it was made, and a link to a PR is often added afterwards.
const OVERLAP_MS = 24 * 60 * 60_000
const MAX_ASKED = 10

const titleOfPr = async (number: number): Promise<string> => {
  const response = await fetch(`https://api.github.com/repos/${REPO}/pulls/${number}`, { headers: { Authorization: `Bearer ${await githubToken()}`, Accept: 'application/vnd.github+json' } })
  return response.ok ? String(((await response.json()) as { title?: unknown }).title ?? '') : ''
}

const closedFeatures = async (): Promise<{ closed: ClosedFeature[]; open: Set<string>; own: SeenBug[] }> => {
  const [{ projects }, marks, archived] = await Promise.all([loadHub(false), itemMarks(), archivedProjects()])
  const finished = projects.filter((project) => project.reopened !== true && !project.error && (marks.archived[featureId(project.ticket)] !== undefined || project.tickets.find((ticket) => ticket.id === project.ticket)?.stateType === 'completed'))
  const times = await closedTimes(finished.map((project) => project.ticket))
  const closed: ClosedFeature[] = [
    ...finished.map((project) => ({ ticket: project.ticket, title: project.title, closedAt: times[project.ticket] ?? marks.archived[featureId(project.ticket)] ?? null, tickets: project.tickets.map((ticket) => ticket.id), prs: project.prs.map(({ repo, number }) => ({ repo, number })), archived: false })),
    ...archived.filter((entry) => !projects.some((project) => project.ticket === entry.ticket)).map((entry) => ({ ticket: entry.ticket, title: entry.title, closedAt: entry.archivedAt, tickets: [entry.ticket, ...(entry.tickets ?? [])], prs: entry.prs ?? [], archived: true })),
  ]
  // A bug can be moved under a closed feature long after it was made, and then no list of new bugs has it.
  const own = finished.flatMap((project) => {
    const closedAt = closed.find((feature) => feature.ticket === project.ticket)?.closedAt ?? null
    return project.tickets
      .filter((ticket) => ticket.bug === true && ticket.id !== project.ticket && closedAt !== null && (ticket.createdAt ?? '') > closedAt)
      .map((ticket): SeenBug => ({ id: ticket.id, title: ticket.title, description: '', url: ticket.url, createdAt: ticket.createdAt ?? null, state: ticket.state, stateType: ticket.stateType, assignee: ticket.assignee ?? null, creator: ticket.creator ?? null, creatorId: ticket.creatorId ?? null, labels: ticket.labels ?? [], parent: ticket.parent ?? project.ticket, prs: ticket.prs, links: [] }))
  })
  return { closed, open: new Set(projects.filter((project) => !project.error && !closed.some((feature) => feature.ticket === project.ticket)).map((project) => project.ticket)), own }
}

const withAskedPrs = async (features: ClosedFeature[], bugs: readonly SeenBug[]): Promise<ClosedFeature[]> => {
  const found: PrKey[] = []
  const titles = await Promise.all(unknownPointers(features, bugs).slice(0, MAX_ASKED).map(async (number) => ({ number, title: await titleOfPr(number).catch(() => '') })))
  return features.map((feature) => (feature.archived && feature.prs.length === 0 ? { ...feature, prs: found.concat(titles.filter(({ title }) => feature.tickets.some((ticket) => title.includes(`[${ticket}]`))).map(({ number }) => ({ repo: REPO, number }))) } : feature))
}

// The check in production also runs after a feature is closed. You are asked whether what it finds brings the feature back.
const fromProduction = async (features: readonly ClosedFeature[], known: readonly Reopened[], at: string): Promise<Reopened[]> => {
  const jobs = await allJobs()
  return features.flatMap((feature) => {
    const job = jobs.findLast((candidate) => candidate.ticket === feature.ticket && candidate.kind === 'monitor')
    if (!job || job.state !== 'done' || !needsYou(job) || known.some((entry) => entry.by === job.id) || (feature.closedAt !== null && (job.finishedAt ?? '') < feature.closedAt)) return []
    return [{ ticket: feature.ticket, title: feature.title, by: job.id, bug: null, pointsAt: '', text: jobSummary(job), at, closedAt: feature.closedAt, waits: true }]
  })
}

const bringBack = async (ticket: string): Promise<void> => {
  if ((await archivedProjects()).some((project) => project.ticket === ticket)) await restoreArchived(ticket)
  const id = featureId(ticket)
  await changeMarks((marks) => {
    const { [id]: _back, ...archived } = marks.archived
    return { ...marks, archived }
  })
  for (const item of (await listWork(true)).items) if (item.archived && item.kind === 'ticket' && item.ticket === ticket) await change(item.id, (before) => ({ ...before, archived: false }))
}

// Your answer to "Production check found something". A second click, or one from an old page, changes nothing.
export const answerReopen = async (body: Record<string, unknown>): Promise<{ text: string }> => {
  const { ticket, by, answer } = body
  if (typeof ticket !== 'string' || !Array.isArray(by) || (answer !== 'reopen' && answer !== 'ignore')) throw new HttpError(400, 'Say which feature, and Reopen or Ignore')
  const asked = waitingEntries((await readReopened()).entries).filter((entry) => entry.ticket === ticket && by.includes(entry.by))
  if (asked.length === 0) return { text: 'This was already answered.' }
  const item = featureId(ticket)
  if (answer === 'ignore') {
    const at = new Date().toISOString()
    await changeReopened((store) => ({ ...store, entries: ignoredNow(store.entries, ticket, asked.map((entry) => entry.by), at) }))
    for (const entry of asked) if (!entry.bug) await markJobSeen(entry.by)
    events.note({ type: 'item.reopen-ignored', by: currentActor(), item, ticket, where: 'app', text: `Left ${ticket} closed: ${asked.map((entry) => (entry.bug ? entry.by : 'the check in production')).join(', ')}` })
    return { text: `${ticket} stays closed.` }
  }
  // Noted as answered only when it is back: one that failed still asks.
  await bringBack(ticket)
  await openedByYou(ticket)
  const [first] = asked
  events.note({ type: 'item.reopened', by: currentActor(), item, ticket, where: 'app', text: first.bug ? `Reopened ${ticket}: ${first.by} points at ${first.pointsAt}` : `Reopened ${ticket}: the check in production found something`, ...(first.bug ? { url: first.bug.url } : {}) })
  await loadHub(true)
  await pollProject(ticket)
  return { text: `${ticket} is open again, in Verify.` }
}

// It never opens a feature: what it finds waits as one row until you choose Reopen or Ignore.
export const lookForReopened = async (): Promise<void> => {
  const at = new Date().toISOString()
  const store = await readReopened()
  const since = store.checkedAt ? Date.parse(store.checkedAt) - OVERLAP_MS : Date.now() - LOOK_BACK_MS
  const { closed, open, own } = await closedFeatures()
  const recent = closed.length > 0 ? await bugsSince(new Date(since).toISOString()) : []
  if (recent === null) return
  const bugs = [...recent, ...own.filter((bug) => !recent.some((other) => other.id === bug.id))]
  const features = await withAskedPrs(closed, bugs)
  const found = [...reopenedBy(features, bugs, store.entries, at), ...(await fromProduction(features, store.entries, at))]
  const back = openEntries(store.entries)
  const states = await ticketsNow([...back, ...waitingEntries(store.entries)].flatMap((entry) => (entry.bug ? [entry.bug.id] : [])))
  await changeReopened((before) => ({
    checkedAt: at,
    entries: settledBySelf([...before.entries.map((entry) => (entry.bug && states[entry.bug.id] ? { ...entry, bug: { ...entry.bug, ...states[entry.bug.id] } } : entry)), ...found.filter((entry) => !before.entries.some((other) => other.by === entry.by))], open, at),
  }))
  for (const ticket of new Set(back.map((entry) => entry.ticket))) await pollProject(ticket)
}

registerTimer({ name: 'reopened', label: 'New bugs on closed features', everyMs: EVERY_MS, safety: 'outward', run: lookForReopened })
