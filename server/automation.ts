import { giveTable, isPaused, mayStart, noteRun } from './autopilot.ts'
import { registerTimer } from './timers.ts'
import { events } from './events.ts'
import { randomUUID } from 'node:crypto'
import path from 'node:path'
import { currentRun, type OnFinish, startRun } from './claude.ts'
import { loadHub, loadTickets, qaCreatorIds, readProjects } from './hub.ts'
import { moveTargetOf } from '../src/hub/jobs.ts'
import { listImprovements } from './improvements.ts'
import { machineOfProject } from './machines.ts'
import { DATA_DIR, githubToken, HttpError, readJson, writeJson } from './store.ts'
import { openReopened } from './reopenStore.ts'
import { repoRoot } from './vm.ts'
import { trackedFixes } from './trackedPrs.ts'
import { channelProblem, checkedChannels, cleanChannel } from '../src/lib/channelNames.ts'
import { fixReasonOf } from '../src/factory/trackPr.ts'
import {
  afterRolloutCheck,
  type AutomationView,
  type BugTicket,
  DEFAULT_SETTINGS,
  isSamePr,
  isWatched,
  type KnownBug,
  type LogEntry,
  type MergedPr,
  newBugs,
  newRollout,
  noticesOf,
  parseRolloutAnswer,
  POLL_EVERY_MS,
  type ProjectSettings,
  settingsFrom,
  type Rollout,
  recheckedRollout,
  rolloutPrompt,
  type ServerNotice,
  TRACK_MERGES_FOR_MS,
  watchReasonOf,
  withBugsSeen,
  worthShowing,
} from '../src/hub/automation.ts'

const FILE = path.join(DATA_DIR, 'automation.json')
const TICK_MS = 60_000
const MAX_LOG = 500
const TEXT = /^[^\n\r]{0,120}$/

interface ProjectState {
  settings: ProjectSettings
  known: Record<string, KnownBug>
  bugs: BugTicket[]
  lastPollAt: string | null
  pollError: string | null
  done: boolean
  holds: Record<string, string>
  holdsEnded: Record<string, string>
}

interface Stored {
  projects: Record<string, ProjectState>
  rollouts: Rollout[]
  log: LogEntry[]
}

const EMPTY_PROJECT: ProjectState = { settings: DEFAULT_SETTINGS, known: {}, bugs: [], lastPollAt: null, pollError: null, done: false, holds: {}, holdsEnded: {} }

const read = async (): Promise<Stored> => {
  const stored = (await readJson(FILE)) as Partial<Stored> | null
  return { projects: stored?.projects ?? {}, rollouts: stored?.rollouts ?? [], log: stored?.log ?? [] }
}

const projectOf = (stored: Stored, ticket: string): ProjectState => ({ ...EMPTY_PROJECT, ...stored.projects[ticket], settings: settingsFrom(stored.projects[ticket]?.settings) })

let writing: Promise<unknown> = Promise.resolve()
const change = (apply: (stored: Stored) => Stored): Promise<Stored> => {
  const next = writing.then(async () => {
    const before = await read()
    const stored = apply(before)
    const known = new Set(before.log)
    for (const entry of stored.log) if (!known.has(entry)) events.note({ type: 'autopilot', by: 'app', ticket: entry.ticket, text: entry.text, url: entry.url })
    const trimmed = { ...stored, log: stored.log.slice(-MAX_LOG) }
    await writeJson(FILE, trimmed)
    return trimmed
  })
  writing = next.catch(() => undefined)
  return next
}

const logged = (stored: Stored, ticket: string, text: string, url?: string): Stored => ({ ...stored, log: [...stored.log, { at: new Date().toISOString(), ticket, text, url }] })

const github = async <T>(apiPath: string): Promise<T> => {
  const response = await fetch(`https://api.github.com${apiPath}`, {
    headers: { Authorization: `Bearer ${await githubToken()}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'pr-review-local' },
  })
  if (!response.ok) throw new Error(`GitHub answered ${response.status} for ${apiPath}`)
  return (await response.json()) as T
}

export interface LivePr {
  number: number
  title: string
  html_url: string
  state: 'open' | 'closed'
  draft: boolean
  merged_at: string | null
  merge_commit_sha: string | null
}

const LIVE_PR_MS = 20_000
const livePrs = new Map<string, { at: number; pr: Promise<LivePr> }>()

export const livePr = (repo: string, number: number): Promise<LivePr> => {
  const key = `${repo}#${number}`
  const known = livePrs.get(key)
  if (known && Date.now() - known.at < LIVE_PR_MS) return known.pr
  const pr = github<LivePr>(`/repos/${repo}/pulls/${number}`)
  livePrs.set(key, { at: Date.now(), pr })
  pr.catch(() => livePrs.delete(key))
  return pr
}

const watchRollout = async (ticket: string, pr: MergedPr, bugTickets: string[], what: string): Promise<void> => {
  await change((stored) =>
    isWatched(stored.rollouts, pr) ? stored : logged({ ...stored, rollouts: [...stored.rollouts, newRollout(ticket, pr, bugTickets, Date.now())] }, ticket, `${what} #${pr.number} merged; watching for it on demo`, pr.url),
  )
}

const mergedPrOf = (repo: string, pr: LivePr): MergedPr | null =>
  pr.merged_at && pr.merge_commit_sha ? { repo, number: pr.number, title: pr.title, url: pr.html_url, mergeSha: pr.merge_commit_sha, mergedAt: pr.merged_at } : null

export const trackMergedFix = async (ticket: string, repo: string, pr: LivePr): Promise<void> => {
  const merged = mergedPrOf(repo, pr)
  if (!merged || !projectOf(await read(), ticket).settings.auto) return
  await watchRollout(ticket, merged, [ticket], 'Fix')
}

const mergedNow = (pr: LivePr, mergeSha: string | null, now: string): LivePr => (mergeSha ? { ...pr, merged_at: pr.merged_at ?? now, merge_commit_sha: mergeSha } : pr)

const improvementPrsOf = async (ticket: string) => new Set((await listImprovements(ticket)).items.map((item) => item.prUrl).filter((url): url is string => url !== null))

export const trackQueueMerge = async (repo: string, number: number, mergeSha: string | null, fixTicket: string | null): Promise<void> => {
  const pr = { repo, number }
  const stored = await read()
  if (isWatched(stored.rollouts, pr)) return
  const known = await loadHub(false)
  const { projects } = known.projects.some((project) => project.prs.some((candidate) => isSamePr(candidate, pr))) ? known : await loadHub(true)
  const wanted = projects.filter((project) => projectOf(stored, project.ticket).settings.auto)
  const live = async () => mergedNow(await github<LivePr>(`/repos/${repo}/pulls/${number}`), mergeSha, new Date().toISOString())
  if (fixTicket && wanted.some((project) => project.ticket === fixTicket)) return trackMergedFix(fixTicket, repo, await live())
  for (const project of wanted) {
    const reason = watchReasonOf(project, pr, await improvementPrsOf(project.ticket))
    if (!reason) continue
    const merged = mergedPrOf(repo, await live())
    if (merged) await watchRollout(project.ticket, merged, reason.bugTickets, reason.what)
    return
  }
  if (fixTicket) await trackMergedFix(fixTicket, repo, await live())
}

const trackMerges = async (ticket: string): Promise<void> => {
  const project = (await loadHub(false)).projects.find((candidate) => candidate.ticket === ticket)
  if (!project) return
  const { rollouts } = await read()
  const [improvementPrs, fixes] = await Promise.all([improvementPrsOf(ticket), trackedFixes()])
  for (const pr of project.prs) {
    if (pr.state !== 'merged' || pr.mergedAt === null || Date.now() - Date.parse(pr.mergedAt) >= TRACK_MERGES_FOR_MS || isWatched(rollouts, pr)) continue
    const reason = watchReasonOf(project, pr, improvementPrs) ?? fixReasonOf(ticket, pr, fixes)
    if (!reason) continue
    const merged = await github<{ merge_commit_sha: string | null }>(`/repos/${pr.repo}/pulls/${pr.number}`)
    if (merged.merge_commit_sha) await watchRollout(ticket, { repo: pr.repo, number: pr.number, title: pr.title, url: pr.url, mergeSha: merged.merge_commit_sha, mergedAt: pr.mergedAt }, reason.bugTickets, reason.what)
  }
}

export const pollProject = async (ticket: string): Promise<void> => {
  const now = new Date().toISOString()
  try {
    const tickets = await loadTickets(ticket)
    if (tickets === null) {
      await change((stored) => ({ ...stored, projects: { ...stored.projects, [ticket]: { ...projectOf(stored, ticket), lastPollAt: now, pollError: 'Linear is not connected or has no such ticket' } } }))
      return
    }
    const reopened = (await openReopened().catch(() => [])).filter((entry) => entry.ticket === ticket)
    const own: BugTicket[] = tickets
      .filter((entry) => entry.bug === true && entry.id !== ticket)
      .map((entry) => ({
        id: entry.id,
        title: entry.title,
        state: entry.state,
        stateType: entry.stateType,
        url: entry.url,
        assignee: entry.assignee ?? null,
        creator: entry.creator ?? null,
        createdAt: entry.createdAt ?? null,
        parent: entry.parent ?? null,
        prs: entry.links.map((link) => link.number),
        labels: entry.labels ?? [],
        creatorId: entry.creatorId ?? null,
      }))
    // A bug that brought the feature back belongs to it, also when Linear does not say so.
    const bugs = [...own, ...reopened.flatMap((entry) => (entry.bug && !own.some((bug) => bug.id === entry.bug?.id) ? [entry.bug] : []))]
    const seen = projectOf(await read(), ticket).bugs
    await change((stored) => {
      const before = projectOf(stored, ticket)
      const known = withBugsSeen(before.known, bugs, now, before.lastPollAt === null)
      const fresh = bugs.filter((bug) => before.lastPollAt !== null && !before.known[bug.id])
      const done = reopened.length === 0 && tickets.find((entry) => entry.id === ticket)?.stateType === 'completed'
      const next = { ...stored, projects: { ...stored.projects, [ticket]: { ...before, known, bugs, lastPollAt: now, pollError: null, done } } }
      return fresh.reduce((state, bug) => logged(state, ticket, `New bug ticket ${bug.id}: ${bug.title}${bug.creator ? ` (from ${bug.creator})` : ''}`, bug.url), next)
    })
    afterPoll(ticket, seen, bugs)
    if (projectOf(await read(), ticket).settings.auto) await trackMerges(ticket)
  } catch (failure) {
    const reason = (failure instanceof Error ? failure.message : String(failure)).slice(0, 240)
    await change((stored) => ({ ...stored, projects: { ...stored.projects, [ticket]: { ...projectOf(stored, ticket), lastPollAt: now, pollError: reason } } }))
  }
}

interface RolloutFollowUp {
  type: 'rollout'
  id: string
}

export const isRolloutFollowUp = (value: unknown): value is RolloutFollowUp => {
  const followUp = value as Partial<RolloutFollowUp> | null
  return typeof followUp === 'object' && followUp !== null && followUp.type === 'rollout' && typeof followUp.id === 'string'
}

const rolloutKey = (id: string) => `rollout:${id.toLowerCase()}`

export const afterRollout =
  ({ id }: RolloutFollowUp): OnFinish =>
  (status, result) => {
    void change((stored) => {
      const before = stored.rollouts.find((rollout) => rollout.id === id)
      if (!before) return stored
      const after = afterRolloutCheck(before, status === 'done' ? parseRolloutAnswer(result) : null, status === 'error' ? result : null, Date.now())
      const next = { ...stored, rollouts: stored.rollouts.map((rollout) => (rollout === before ? after : rollout)) }
      if (after.state === before.state) return next
      const said = after.state === 'on-demo' ? `Bug fix #${after.number} is on demo` : after.state === 'waiting' ? `#${after.number} is not on demo yet` : `#${after.number}: ${after.note}`
      return logged(next, after.ticket, said, `https://github.com/${after.repo}/pull/${after.number}`)
    }).catch((error: unknown) => console.error('[pr-review] rollout check could not be saved', error))
  }

const checkRollout = async (rollout: Rollout): Promise<void> => {
  const key = rolloutKey(rollout.id)
  if (currentRun(key)?.status === 'running') return
  const machine = await machineOfProject(rollout.ticket)
  const followUp: RolloutFollowUp = { type: 'rollout', id: rollout.id }
  try {
    const cwd = (await repoRoot(rollout.repo, machine.host)).root
    if (!cwd) throw new Error(`the code of ${rollout.repo} is not on ${machine.name}`)
    startRun(key, { kind: 'rollout', prompt: rolloutPrompt(rollout.mergeSha), path: cwd, sessionId: randomUUID(), resume: false, host: machine.host }, afterRollout(followUp), followUp)
  } catch (failure) {
    afterRollout(followUp)('error', failure instanceof Error ? failure.message : String(failure), { id: '', kind: 'rollout', status: 'error', startedAt: '', finishedAt: null, sessionId: '', result: null, events: [] })
  }
}

let ticking = false
const tick = async () => {
  if (ticking) return
  ticking = true
  try {
    const [stored, { projects }] = await Promise.all([read(), readProjects()])
    for (const { ticket } of projects) {
      const last = projectOf(stored, ticket).lastPollAt
      if (last === null || Date.now() - Date.parse(last) >= POLL_EVERY_MS) await pollProject(ticket)
    }
    for (const rollout of (await read()).rollouts) {
      const due = (rollout.state === 'waiting' || rollout.state === 'blocked') && Date.parse(rollout.nextCheckAt) <= Date.now()
      if (!due || (await mayStart(rollout.ticket, projectOf(stored, rollout.ticket).settings.auto, 'check-demo')).do !== 'run') continue
      await checkRollout(rollout)
      if (rollout.checks === 0) await noteRun({ project: rollout.ticket, action: 'watch', key: `watch:${rollout.id}`, run: rolloutKey(rollout.id), text: `Autopilot watches #${rollout.number} until it is on demo` })
    }
  } finally {
    ticking = false
  }
}

registerTimer({ name: 'automation', label: 'Autopilot', everyMs: TICK_MS, safety: 'outward', run: tick })

export const recheckRollouts = async (ticket: string, ids: string[]): Promise<void> => {
  const stored = await change((before) => ({ ...before, rollouts: before.rollouts.map((rollout) => (rollout.ticket === ticket && ids.includes(rollout.id) && rollout.state !== 'on-demo' ? recheckedRollout(rollout, Date.now()) : rollout)) }))
  for (const rollout of stored.rollouts.filter((entry) => entry.ticket === ticket && ids.includes(entry.id) && entry.state === 'waiting')) await checkRollout(rollout)
}

export const hideRollouts = async (ticket: string, ids: string[]): Promise<void> => {
  await change((before) => ({ ...before, rollouts: before.rollouts.map((rollout) => (rollout.ticket === ticket && ids.includes(rollout.id) ? { ...rollout, hidden: true, dismissed: true } : rollout)) }))
}

export const fixSeenOnDemo = async (ticket: string, prNumber: number): Promise<void> => {
  await change((stored) => ({
    ...stored,
    rollouts: stored.rollouts.map((rollout) => (rollout.ticket === ticket && rollout.number === prNumber && rollout.state !== 'on-demo' ? { ...rollout, state: 'on-demo' as const, note: 'the test on demo saw the fix working', dismissed: true } : rollout)),
  }))
}

export const automationState = async (ticket: string) => {
  const stored = await read()
  const project = projectOf(stored, ticket)
  return { settings: project.settings, bugs: project.bugs, done: project.done, holds: project.holds, holdsEnded: project.holdsEnded, rollouts: stored.rollouts.filter((rollout) => rollout.ticket === ticket) }
}

export const automationFacts = async () => {
  const stored = await read()
  const projects = Object.fromEntries(
    Object.keys(stored.projects).map((ticket) => {
      const { settings, bugs, known, holds } = projectOf(stored, ticket)
      return [ticket, { settings, bugs, known, holds }]
    }),
  )
  return { projects, rollouts: stored.rollouts, log: stored.log }
}

export const isAutomatic = async (ticket: string): Promise<boolean> => projectOf(await read(), ticket).settings.auto && !(await isPaused())

export const projectSwitch = async (ticket: string): Promise<boolean> => projectOf(await read(), ticket).settings.auto

export const loadAutomation = async (ticket: string): Promise<AutomationView> => (await loadAutomations([ticket])).get(ticket) as AutomationView

export const loadAutomations = async (tickets: readonly string[]): Promise<Map<string, AutomationView>> => {
  const [stored, qa] = await Promise.all([read(), qaCreatorIds()])
  return new Map(tickets.map((ticket) => [ticket, viewOf(stored, qa, ticket)]))
}

const viewOf = (stored: Stored, qa: string[], ticket: string): AutomationView => {
  const project = projectOf(stored, ticket)
  const fresh = new Set(newBugs(project.known, project.bugs).map((bug) => bug.id))
  return {
    ticket,
    settings: project.settings,
    bugs: project.bugs.map((bug) => ({ ...bug, firstSeenAt: project.known[bug.id]?.firstSeenAt ?? null, isNew: fresh.has(bug.id), moveTo: moveTargetOf(bug.creatorId, qa) })),
    rollouts: stored.rollouts.filter((rollout) => rollout.ticket === ticket && rollout.hidden !== true).slice(-20),
    holds: project.holds,
    log: stored.log.filter((entry) => entry.ticket === ticket && worthShowing(entry)).slice(-40),
    lastPollAt: project.lastPollAt,
    pollError: project.pollError,
    linear: project.pollError !== 'Linear is not connected or has no such ticket',
  }
}

const cleanText = (value: unknown): string | null => {
  if (value === null || value === undefined || value === '') return null
  if (typeof value !== 'string' || !TEXT.test(value)) throw new HttpError(400, 'Use one short line of text')
  return value.trim() || null
}

export const saveAutomationSettings = async (ticket: string, body: Record<string, unknown>): Promise<AutomationView> => {
  if (typeof body.auto !== 'boolean') throw new HttpError(400, 'auto must be true or false')
  const auto = body.auto
  const slackChannel = cleanText(body.slackChannel) === null ? null : cleanChannel(body.slackChannel)
  if (slackChannel === null && cleanText(body.slackChannel) !== null) throw new HttpError(400, channelProblem(body.slackChannel))
  // A page loaded before the update does not send the channels to read: they stay.
  const reading = body.readChannels === undefined ? null : checkedChannels(body.readChannels)
  if (reading && 'problem' in reading) throw new HttpError(400, reading.problem)
  const fullstack = cleanText(body.fullstack)
  await change((stored) => {
    const before = projectOf(stored, ticket)
    const settings: ProjectSettings = { fullstack, slackChannel, readChannels: reading?.channels ?? before.settings.readChannels, auto }
    return { ...stored, projects: { ...stored.projects, [ticket]: { ...before, settings } } }
  })
  return loadAutomation(ticket)
}

const BUG_ID = /^[A-Za-z][A-Za-z0-9]{1,9}-\d{1,7}$/

export const saveHold = async (ticket: string, body: Record<string, unknown>): Promise<AutomationView> => {
  const bug = typeof body.bug === 'string' && BUG_ID.test(body.bug) ? body.bug.toUpperCase() : null
  if (!bug) throw new HttpError(400, 'Which bug?')
  const note = cleanText(body.note)
  await change((stored) => {
    const before = projectOf(stored, ticket)
    const { [bug]: held, ...others } = before.holds
    const { [bug]: _ended, ...endedBefore } = before.holdsEnded
    const holdsEnded = note ? endedBefore : held ? { ...endedBefore, [bug]: new Date().toISOString() } : before.holdsEnded
    const next = { ...stored, projects: { ...stored.projects, [ticket]: { ...before, holds: note ? { ...others, [bug]: note } : others, holdsEnded } } }
    return logged(next, ticket, note ? `${bug} waits for another part: ${note}` : `${bug}: the other part is done`)
  })
  return loadAutomation(ticket)
}

export const pollNow = async (ticket: string): Promise<AutomationView> => {
  await pollProject(ticket)
  return loadAutomation(ticket)
}

export const automationNotices = async (): Promise<{ notices: ServerNotice[] }> => {
  const [stored, { projects }] = await Promise.all([read(), readProjects()])
  const fresh = projects.map(({ ticket }) => {
    const project = projectOf(stored, ticket)
    return { ticket, fresh: newBugs(project.known, project.bugs) }
  })
  return { notices: noticesOf(fresh, stored.rollouts) }
}

export const dismissNotice = async (body: Record<string, unknown>): Promise<{ notices: ServerNotice[] }> => {
  const id = typeof body.id === 'string' ? body.id : ''
  const now = new Date().toISOString()
  await change((stored) => {
    if (id.startsWith('qa-bugs:')) {
      const ticket = id.slice('qa-bugs:'.length)
      const project = projectOf(stored, ticket)
      const known = Object.fromEntries(Object.entries(project.known).map(([bug, entry]) => [bug, { ...entry, seenAt: entry.seenAt ?? now }]))
      return { ...stored, projects: { ...stored.projects, [ticket]: { ...project, known } } }
    }
    if (id.startsWith('rollout:')) return { ...stored, rollouts: stored.rollouts.map((rollout) => (`rollout:${rollout.id}` === id ? { ...rollout, dismissed: true } : rollout)) }
    return stored
  })
  return automationNotices()
}

export const setSwitch = async (ticket: string, auto: boolean): Promise<void> => {
  await change((stored) => {
    const before = projectOf(stored, ticket)
    return before.settings.auto === auto && stored.projects[ticket] ? stored : { ...stored, projects: { ...stored.projects, [ticket]: { ...before, settings: { ...before.settings, auto } } } }
  })
}

export const watchNewProject = async (ticket: string): Promise<void> => setSwitch(ticket, (await giveTable(ticket)).on)

// You asked to follow this fix, so it is on; what it may do by itself is the policy for bugs without a feature, with your answers when you made the bug.
export const watchStandaloneFix = async (ticket: string, work: string | null = null): Promise<void> => {
  await giveTable(ticket, true, work)
  await setSwitch(ticket, true)
}

let afterPoll: (ticket: string, before: BugTicket[], after: BugTicket[]) => void = () => undefined
export const onBugsPolled = (follow: typeof afterPoll) => {
  afterPoll = follow
}
