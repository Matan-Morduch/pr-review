import { type ClosedFeature, openEntries, type PrKey, type Reopened, reopenedBy, type SeenBug, unknownPointers } from '../src/factory/reopen.ts'
import { featureId } from '../src/factory/ids.ts'
import { jobSummary, needsYou } from '../src/hub/jobs.ts'
import { pollProject } from './automation.ts'
import { events } from './events.ts'
import { bugsSince, closedTimes, loadHub, ticketsNow } from './hub.ts'
import { changeMarks, itemMarks } from './items.ts'
import { allJobs } from './jobs.ts'
import { archivedProjects, restoreArchived } from './projectSettings.ts'
import { changeReopened, readReopened } from './reopenStore.ts'
import { githubToken } from './store.ts'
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

const closedFeatures = async (): Promise<ClosedFeature[]> => {
  const [{ projects }, marks, archived] = await Promise.all([loadHub(false), itemMarks(), archivedProjects()])
  const finished = projects.filter((project) => project.reopened !== true && !project.error && (marks.archived[featureId(project.ticket)] !== undefined || project.tickets.find((ticket) => ticket.id === project.ticket)?.stateType === 'completed'))
  const times = await closedTimes(finished.map((project) => project.ticket))
  return [
    ...finished.map((project) => ({ ticket: project.ticket, title: project.title, closedAt: times[project.ticket] ?? marks.archived[featureId(project.ticket)] ?? null, tickets: project.tickets.map((ticket) => ticket.id), prs: project.prs.map(({ repo, number }) => ({ repo, number })), archived: false })),
    ...archived.filter((entry) => !projects.some((project) => project.ticket === entry.ticket)).map((entry) => ({ ticket: entry.ticket, title: entry.title, closedAt: entry.archivedAt, tickets: [entry.ticket, ...(entry.tickets ?? [])], prs: entry.prs ?? [], archived: true })),
  ]
}

const withAskedPrs = async (features: ClosedFeature[], bugs: readonly SeenBug[]): Promise<ClosedFeature[]> => {
  const found: PrKey[] = []
  const titles = await Promise.all(unknownPointers(features, bugs).slice(0, MAX_ASKED).map(async (number) => ({ number, title: await titleOfPr(number).catch(() => '') })))
  return features.map((feature) => (feature.archived && feature.prs.length === 0 ? { ...feature, prs: found.concat(titles.filter(({ title }) => feature.tickets.some((ticket) => title.includes(`[${ticket}]`))).map(({ number }) => ({ repo: REPO, number }))) } : feature))
}

// The check in production also runs after a feature is closed. What it finds brings the feature back.
const fromProduction = async (features: readonly ClosedFeature[], known: readonly Reopened[], at: string): Promise<Reopened[]> => {
  const jobs = await allJobs()
  return features.flatMap((feature) => {
    const job = jobs.findLast((candidate) => candidate.ticket === feature.ticket && candidate.kind === 'monitor')
    if (!job || job.state !== 'done' || !needsYou(job) || known.some((entry) => entry.by === job.id) || (feature.closedAt !== null && (job.finishedAt ?? '') < feature.closedAt)) return []
    return [{ ticket: feature.ticket, title: feature.title, by: job.id, bug: null, pointsAt: '', text: jobSummary(job), at, closedAt: feature.closedAt }]
  })
}

const bringBack = async (entry: Reopened, features: readonly ClosedFeature[]): Promise<void> => {
  if (features.find((feature) => feature.ticket === entry.ticket)?.archived) await restoreArchived(entry.ticket)
  const id = featureId(entry.ticket)
  await changeMarks((marks) => {
    const { [id]: _back, ...archived } = marks.archived
    return { ...marks, archived }
  })
  for (const item of (await listWork(true)).items) if (item.archived && item.kind === 'ticket' && item.ticket === entry.ticket) await change(item.id, (before) => ({ ...before, archived: false }))
  events.note({ type: 'item.reopened', by: 'app', item: id, ticket: entry.ticket, where: 'app', text: entry.bug ? `Reopened ${entry.ticket}: ${entry.by} points at ${entry.pointsAt}` : `Reopened ${entry.ticket}: the check in production found something`, ...(entry.bug ? { url: entry.bug.url } : {}) })
}

export const lookForReopened = async (): Promise<void> => {
  const at = new Date().toISOString()
  const store = await readReopened()
  const since = store.checkedAt ? Date.parse(store.checkedAt) - OVERLAP_MS : Date.now() - LOOK_BACK_MS
  const closed = await closedFeatures()
  const bugs = closed.length > 0 ? await bugsSince(new Date(since).toISOString()) : []
  if (bugs === null) return
  const features = await withAskedPrs(closed, bugs)
  const found: Reopened[] = []
  // Noted as done only when it is back: one that failed, or that a restart cut off, is tried again.
  for (const entry of [...reopenedBy(features, bugs, store.entries, at), ...(await fromProduction(features, store.entries, at))])
    await bringBack(entry, features).then(
      () => found.push(entry),
      (error: unknown) => console.error(`[pr-review] ${entry.ticket} could not be brought back`, error),
    )
  const open = openEntries(store.entries)
  const states = await ticketsNow(open.flatMap((entry) => (entry.bug ? [entry.bug.id] : [])))
  await changeReopened((before) => ({
    checkedAt: at,
    entries: [...before.entries.map((entry) => (entry.bug && states[entry.bug.id] ? { ...entry, bug: { ...entry.bug, ...states[entry.bug.id] } } : entry)), ...found],
  }))
  if (found.length > 0) await loadHub(true)
  for (const ticket of new Set([...found, ...open].map((entry) => entry.ticket))) await pollProject(ticket)
}

registerTimer({ name: 'reopened', label: 'New bugs on closed features', everyMs: EVERY_MS, safety: 'outward', run: lookForReopened })
