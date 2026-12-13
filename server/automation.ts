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
import { repoRoot } from './vm.ts'
import {
  afterRolloutCheck,
  type AutomationView,
  type BugTicket,
  DEFAULT_SETTINGS,
  firstCheckAt,
  type KnownBug,
  type LogEntry,
  newBugs,
  noticesOf,
  parseRolloutAnswer,
  POLL_EVERY_MS,
  type ProjectSettings,
  type Rollout,
  recheckedRollout,
  rolloutPrompt,
  type ServerNotice,
  TRACK_MERGES_FOR_MS,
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
}

interface Stored {
  projects: Record<string, ProjectState>
  rollouts: Rollout[]
  log: LogEntry[]
}

const EMPTY_PROJECT: ProjectState = { settings: DEFAULT_SETTINGS, known: {}, bugs: [], lastPollAt: null, pollError: null, done: false, holds: {} }

const read = async (): Promise<Stored> => {
  const stored = (await readJson(FILE)) as Partial<Stored> | null
  return { projects: stored?.projects ?? {}, rollouts: stored?.rollouts ?? [], log: stored?.log ?? [] }
}

const projectOf = (stored: Stored, ticket: string): ProjectState => ({ ...EMPTY_PROJECT, ...stored.projects[ticket], settings: { ...DEFAULT_SETTINGS, ...stored.projects[ticket]?.settings } })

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

export const trackMergedFix = async (ticket: string, repo: string, pr: LivePr): Promise<void> => {
  if (!pr.merged_at || !pr.merge_commit_sha || !projectOf(await read(), ticket).settings.auto) return
  const rollout: Rollout = {
    id: `${repo}#${pr.number}`,
    ticket,
    repo,
    number: pr.number,
    title: pr.title,
    bugTickets: [ticket],
    mergeSha: pr.merge_commit_sha,
    mergedAt: pr.merged_at,
    state: 'waiting',
    note: 'merged, waiting for the rollout to demo',
    checks: 0,
    blockedChecks: 0,
    lastCheckAt: null,
    nextCheckAt: firstCheckAt(pr.merged_at, Date.now()),
    dismissed: false,
  }
  await change((stored) => (stored.rollouts.some((known) => known.id === rollout.id) ? stored : logged({ ...stored, rollouts: [...stored.rollouts, rollout] }, ticket, `Fix #${pr.number} merged; watching for it on demo`, pr.html_url)))
}

const trackMerges = async (ticket: string): Promise<void> => {
  const project = (await loadHub(false)).projects.find((candidate) => candidate.ticket === ticket)
  if (!project) return
  const tracked = new Set((await read()).rollouts.map((rollout) => rollout.id))
  const improvementPrs = new Set((await listImprovements(ticket)).items.map((item) => item.prUrl).filter((url): url is string => url !== null))
  const recent = project.prs.filter((pr) => (pr.bug === true || improvementPrs.has(pr.url)) && pr.state === 'merged' && pr.mergedAt !== null && Date.now() - Date.parse(pr.mergedAt) < TRACK_MERGES_FOR_MS && !tracked.has(`${pr.repo}#${pr.number}`))
  for (const pr of recent) {
    const merged = await github<{ merge_commit_sha: string | null }>(`/repos/${pr.repo}/pulls/${pr.number}`)
    if (!merged.merge_commit_sha || !pr.mergedAt) continue
    const rollout: Rollout = {
      id: `${pr.repo}#${pr.number}`,
      ticket,
      repo: pr.repo,
      number: pr.number,
      title: pr.title,
      bugTickets: project.tickets.filter((entry) => entry.bug === true && pr.tickets.includes(entry.id)).map((entry) => entry.id),
      mergeSha: merged.merge_commit_sha,
      mergedAt: pr.mergedAt,
      state: 'waiting',
      note: 'merged, waiting for the rollout to demo',
      checks: 0,
      blockedChecks: 0,
      lastCheckAt: null,
      nextCheckAt: firstCheckAt(pr.mergedAt, Date.now()),
      dismissed: false,
    }
    await change((stored) => (stored.rollouts.some((known) => known.id === rollout.id) ? stored : logged({ ...stored, rollouts: [...stored.rollouts, rollout] }, ticket, `${pr.bug === true ? 'Bug fix' : 'Improvement'} #${pr.number} merged; watching for it on demo`, pr.url)))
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
    const bugs: BugTicket[] = tickets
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
    await change((stored) => {
      const before = projectOf(stored, ticket)
      const known = withBugsSeen(before.known, bugs, now, before.lastPollAt === null)
      const fresh = bugs.filter((bug) => before.lastPollAt !== null && !before.known[bug.id])
      const done = tickets.find((entry) => entry.id === ticket)?.stateType === 'completed'
      const next = { ...stored, projects: { ...stored.projects, [ticket]: { ...before, known, bugs, lastPollAt: now, pollError: null, done } } }
      return fresh.reduce((state, bug) => logged(state, ticket, `New bug ticket ${bug.id}: ${bug.title}${bug.creator ? ` (from ${bug.creator})` : ''}`, bug.url), next)
    })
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
    if (!cwd) throw new Error(`no clone of ${rollout.repo} on ${machine.name}`)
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
      if (due && projectOf(stored, rollout.ticket).settings.auto) await checkRollout(rollout)
    }
  } catch (error) {
    console.error('[pr-review] automation tick failed', error)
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
    rollouts: stored.rollouts.map((rollout) => (rollout.ticket === ticket && rollout.number === prNumber && rollout.state !== 'on-demo' ? { ...rollout, state: 'on-demo' as const, note: 'the dev test saw the fix working on demo', dismissed: true } : rollout)),
  }))
}

export const automationState = async (ticket: string) => {
  const stored = await read()
  const project = projectOf(stored, ticket)
  return { settings: project.settings, bugs: project.bugs, done: project.done, holds: project.holds, rollouts: stored.rollouts.filter((rollout) => rollout.ticket === ticket) }
}

export const isAutomatic = async (ticket: string): Promise<boolean> => projectOf(await read(), ticket).settings.auto

export const loadAutomation = async (ticket: string): Promise<AutomationView> => {
  const stored = await read()
  const project = projectOf(stored, ticket)
  const fresh = new Set(newBugs(project.known, project.bugs).map((bug) => bug.id))
  const qa = await qaCreatorIds()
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
  const settings: ProjectSettings = { fullstack: cleanText(body.fullstack), slackChannel: cleanText(body.slackChannel), auto: body.auto }
  await change((stored) => {
    const before = projectOf(stored, ticket)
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
    const { [bug]: _dropped, ...others } = before.holds
    const next = { ...stored, projects: { ...stored.projects, [ticket]: { ...before, holds: note ? { ...others, [bug]: note } : others } } }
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

export const watchNewProject = async (ticket: string): Promise<void> => {
  await change((stored) => {
    const before = projectOf(stored, ticket)
    return { ...stored, projects: { ...stored.projects, [ticket]: { ...before, settings: { ...before.settings, auto: true } } } }
  })
}
