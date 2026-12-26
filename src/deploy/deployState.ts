import { featureId } from '../factory/ids'
import { itemLink, prLink } from '../factory/shell/routes'
import type { DryRun, PendingCommit } from './changelog'

export interface DeploySettings {
  machine: string
  path: string
}

// What the app used before Deploy set itself up. Only a deploy.json saved by that version, without settings of its own, still means it.
export const OLD_DEPLOY_SETTINGS: DeploySettings = { machine: 'MacBook', path: '/Users/matanmorduch/Desktop/Projects/Anchor/anchor-deployment' }

export interface ListRecord {
  at: string
  force: boolean
  outcome: 'pending' | 'nothing'
  commits: PendingCommit[]
}

export interface Attempt {
  at: string
  by: string
  outcome: 'pending' | 'nothing' | 'frozen' | 'failed'
  reason: string | null
}

// A commit of yours seen waiting: the machine is asked whether production has it now.
export interface Watched {
  sha: string
  pr: number | null
  tickets: string[]
  title: string
  since: string
}

// `since` is when the production commit that first held it was made; null when the machine could not tell.
export interface Shipped {
  sha: string
  pr: number | null
  tickets: string[]
  title: string
  since: string | null
  seenAt: string
}

export type DeployOutcome = 'running' | 'deployed' | 'nothing' | 'frozen' | 'failed' | 'stopped'

export interface DeployRecord {
  id: string
  startedAt: string
  endedAt: string | null
  by: string
  machine: string
  message: string
  force: boolean
  commits: PendingCommit[]
  result: DeployOutcome
  reason: string | null
  // The checkout, origin/production and #production-updates are as they were: lifecycle stopped before it committed.
  untouched: boolean
  warnings: string[]
  output: string
}

// What the last dry run's machine said about a real deploy getting past lifecycle's own checks (Slack token, gh).
export interface Ready {
  at: string
  ok: boolean
  reason: string | null
}

export interface DeployStore {
  // null until the setup on the Deploy page passed its check.
  settings: DeploySettings | null
  list: ListRecord | null
  forceList: ListRecord | null
  last: Attempt | null
  freeze: { on: boolean; at: string } | null
  ready: Ready | null
  watched: Watched[]
  shipped: Shipped[]
  deploys: DeployRecord[]
}

export interface Check {
  inProd: boolean | null
  since: string | null
}

export interface YoursProject {
  ticket: string
  title: string
  tickets: readonly { id: string }[]
  prs: readonly { repo: string; number: number }[]
}

export interface Yours {
  project: string
  name: string
  pr: number | null
  href: string
}

export type ShownCommit = PendingCommit & { yours: Yours | null }
export type ShownShipped = Shipped & { yours: Yours | null }

const KEEP_MS = 14 * 24 * 60 * 60_000
const SHIPPED_CHIP_MS = 3 * 24 * 60 * 60_000
export const MAX_DEPLOYS = 30

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
const text = (value: unknown): value is string => typeof value === 'string'
const strings = (value: unknown): string[] => (Array.isArray(value) ? value.filter(text) : [])
const prOf = (value: unknown): number | null => (typeof value === 'number' && Number.isInteger(value) && value > 0 ? value : null)

const commitFrom = (raw: unknown): PendingCommit | null =>
  isObject(raw) && text(raw.sha) && text(raw.title) ? { sha: raw.sha, email: text(raw.email) ? raw.email : '', author: text(raw.author) ? raw.author : '', title: raw.title, tickets: strings(raw.tickets), pr: prOf(raw.pr) } : null
const commitsFrom = (raw: unknown): PendingCommit[] => (Array.isArray(raw) ? raw.flatMap((entry) => commitFrom(entry) ?? []) : [])

const listFrom = (raw: unknown): ListRecord | null =>
  isObject(raw) && text(raw.at) && (raw.outcome === 'pending' || raw.outcome === 'nothing') ? { at: raw.at, force: raw.force === true, outcome: raw.outcome, commits: commitsFrom(raw.commits) } : null

const OUTCOMES = new Set(['pending', 'nothing', 'frozen', 'failed'])
const attemptFrom = (raw: unknown): Attempt | null =>
  isObject(raw) && text(raw.at) && OUTCOMES.has(String(raw.outcome)) ? { at: raw.at, by: text(raw.by) ? raw.by : 'app', outcome: raw.outcome as Attempt['outcome'], reason: text(raw.reason) ? raw.reason : null } : null

const watchedFrom = (raw: unknown): Watched | null =>
  isObject(raw) && text(raw.sha) && text(raw.since) ? { sha: raw.sha, pr: prOf(raw.pr), tickets: strings(raw.tickets), title: text(raw.title) ? raw.title : '', since: raw.since } : null
const shippedFrom = (raw: unknown): Shipped | null =>
  isObject(raw) && text(raw.sha) && text(raw.seenAt) ? { sha: raw.sha, pr: prOf(raw.pr), tickets: strings(raw.tickets), title: text(raw.title) ? raw.title : '', since: text(raw.since) ? raw.since : null, seenAt: raw.seenAt } : null

const RESULTS = new Set(['running', 'deployed', 'nothing', 'frozen', 'failed', 'stopped'])
const deployFrom = (raw: unknown): DeployRecord | null =>
  isObject(raw) && text(raw.id) && text(raw.startedAt) && RESULTS.has(String(raw.result))
    ? {
        id: raw.id,
        startedAt: raw.startedAt,
        endedAt: text(raw.endedAt) ? raw.endedAt : null,
        by: text(raw.by) ? raw.by : 'you',
        machine: text(raw.machine) ? raw.machine : '',
        message: text(raw.message) ? raw.message : '',
        force: raw.force === true,
        commits: commitsFrom(raw.commits),
        result: raw.result as DeployOutcome,
        reason: text(raw.reason) ? raw.reason : null,
        untouched: raw.untouched === true,
        warnings: strings(raw.warnings),
        output: text(raw.output) ? raw.output : '',
      }
    : null

const many = <T>(raw: unknown, one: (value: unknown) => T | null): T[] => (Array.isArray(raw) ? raw.flatMap((entry) => one(entry) ?? []) : [])

const MACHINE_NAME = /^[A-Za-z0-9][A-Za-z0-9 ._-]{0,39}$/
const SAFE_PATH = /^\/[A-Za-z0-9._ /-]{1,300}$/

export const settingsFrom = (raw: unknown): DeploySettings | { problem: string } => {
  const given = isObject(raw) ? raw : {}
  const machine = text(given.machine) ? given.machine.trim() : ''
  const folder = text(given.path) ? given.path.trim().replace(/\/+$/, '') : ''
  if (!MACHINE_NAME.test(machine)) return { problem: 'Give the name of a machine from Settings › Connections' }
  if (!SAFE_PATH.test(folder) || folder.split('/').some((part) => part === '..' || part === '.')) return { problem: 'Type the whole path of the folder, like /Users/you/anchor-deployment' }
  return { machine, path: folder }
}

const readyFrom = (raw: unknown): Ready | null => (isObject(raw) && text(raw.at) && typeof raw.ok === 'boolean' ? { at: raw.at, ok: raw.ok, reason: text(raw.reason) ? raw.reason : null } : null)

export const readDeployStore = (raw: unknown): DeployStore => {
  const given = isObject(raw) ? raw : {}
  const settings = settingsFrom(given.settings)
  const freeze = isObject(given.freeze) && typeof given.freeze.on === 'boolean' && text(given.freeze.at) ? { on: given.freeze.on, at: given.freeze.at } : null
  return {
    settings: 'problem' in settings ? (Object.keys(given).some((key) => key !== 'settings') ? OLD_DEPLOY_SETTINGS : null) : settings,
    list: listFrom(given.list),
    forceList: listFrom(given.forceList),
    last: attemptFrom(given.last),
    freeze,
    ready: readyFrom(given.ready),
    watched: many(given.watched, watchedFrom),
    shipped: many(given.shipped, shippedFrom),
    deploys: many(given.deploys, deployFrom),
  }
}

export const yoursOf = (commit: Pick<PendingCommit, 'pr' | 'tickets'>, projects: readonly YoursProject[], repo: string): Yours | null => {
  const byPr = commit.pr === null ? undefined : projects.find((project) => project.prs.some((pr) => pr.repo.toLowerCase() === repo.toLowerCase() && pr.number === commit.pr))
  if (byPr && commit.pr !== null) return { project: byPr.ticket, name: byPr.title, pr: commit.pr, href: prLink(repo, commit.pr) }
  const named = new Set(commit.tickets.map((ticket) => ticket.toUpperCase()))
  const byTicket = projects.find((project) => named.has(project.ticket.toUpperCase()) || project.tickets.some((ticket) => named.has(ticket.id.toUpperCase())))
  return byTicket ? { project: byTicket.ticket, name: byTicket.title, pr: null, href: itemLink(featureId(byTicket.ticket)) } : null
}

export const withYours = <C extends Pick<PendingCommit, 'pr' | 'tickets'>>(commits: readonly C[], projects: readonly YoursProject[], repo: string): (C & { yours: Yours | null })[] => {
  const shown = commits.map((commit) => ({ ...commit, yours: yoursOf(commit, projects, repo) }))
  return [...shown.filter((commit) => commit.yours !== null), ...shown.filter((commit) => commit.yours === null)]
}

export const deployCount = (store: Pick<DeployStore, 'list'>): number => (store.list?.outcome === 'pending' ? store.list.commits.length : 0)

// The page shows yours first, so the order it sends back is not the changelog's.
export const sameList = (commits: readonly PendingCommit[], shas: readonly string[]): boolean => {
  const sent = new Set(shas)
  return commits.length === shas.length && sent.size === shas.length && commits.every((commit) => sent.has(commit.sha))
}

export interface RemoteOutcome {
  at: string
  by: string
  force: boolean
  dry: DryRun | null
  problem: string | null
  freeze: boolean | null
  checks: Record<string, Check>
  projects: readonly YoursProject[]
  repo: string
  ready?: { ok: boolean; reason: string | null }
}

const recent = (at: string, now: string) => Date.parse(now) - Date.parse(at) < KEEP_MS

export const afterRemote = (store: DeployStore, outcome: RemoteOutcome): DeployStore => {
  const { at, by, force, dry, problem, freeze, checks, projects, repo, ready } = outcome
  const kind: Attempt['outcome'] = problem !== null || dry === null ? 'failed' : dry.kind
  const reason = problem ?? (dry?.kind === 'failed' ? dry.reason : null)
  const listed: ListRecord | null = !problem && dry && (dry.kind === 'pending' || dry.kind === 'nothing') ? { at, force, outcome: dry.kind, commits: dry.kind === 'pending' ? dry.commits : [] } : null
  const list = listed && !force ? listed : store.list
  const frozen = !problem && dry?.kind === 'frozen' ? true : freeze

  const proved = store.watched.filter((entry) => checks[entry.sha]?.inProd === true)
  const shipped = [...store.shipped.filter((entry) => !proved.some((one) => one.sha === entry.sha)), ...proved.map((entry) => ({ sha: entry.sha, pr: entry.pr, tickets: entry.tickets, title: entry.title, since: checks[entry.sha]?.since ?? null, seenAt: at }))]
  const known = new Set([...store.watched.map((entry) => entry.sha), ...shipped.map((entry) => entry.sha)])
  const fresh = (listed && !force ? listed.commits : []).filter((commit) => !known.has(commit.sha) && yoursOf(commit, projects, repo) !== null)
  const waiting = new Set((list?.commits ?? []).map((commit) => commit.sha))
  const watched = [...store.watched.filter((entry) => !proved.includes(entry)), ...fresh.map((commit) => ({ sha: commit.sha, pr: commit.pr, tickets: commit.tickets, title: commit.title, since: at }))].filter((entry) => waiting.has(entry.sha) || recent(entry.since, at))

  return {
    ...store,
    list,
    forceList: listed && force ? listed : store.forceList,
    last: { at, by, outcome: kind, reason },
    freeze: frozen === null ? store.freeze : { on: frozen, at },
    ready: ready ? { at, ok: ready.ok, reason: ready.reason } : store.ready,
    watched,
    shipped: shipped.filter((entry) => recent(entry.seenAt, at)),
  }
}

export type Chip = { kind: 'waiting'; text: string } | { kind: 'shipped'; text: string } | null

export interface ChipView {
  pending: readonly (Pick<PendingCommit, 'pr'> & { yours: Yours | null })[]
  shipped: readonly ShownShipped[]
}

const pad = (value: number) => String(value).padStart(2, '0')
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

export const sinceText = (iso: string, now: Date): string => {
  const at = new Date(iso)
  const time = `${pad(at.getHours())}:${pad(at.getMinutes())}`
  return at.toDateString() === now.toDateString() ? time : `${MONTHS[at.getMonth()]} ${at.getDate()}, ${time}`
}

const shippedChip = (entry: ShownShipped, now: Date): Chip => ({ kind: 'shipped', text: entry.since ? `In production since ${sinceText(entry.since, now)}` : 'In production' })
const WAITING = 'Not in production yet'

export const chipForPr = (view: ChipView, repo: string, number: number, now: Date, deployRepo = 'anchor-g/mono'): Chip => {
  if (repo.toLowerCase() !== deployRepo.toLowerCase()) return null
  if (view.pending.some((commit) => commit.pr === number)) return { kind: 'waiting', text: WAITING }
  const shipped = view.shipped.find((entry) => entry.pr === number)
  return shipped ? shippedChip(shipped, now) : null
}

const newest = (entries: readonly ShownShipped[]) => [...entries].sort((a, b) => Date.parse(b.since ?? b.seenAt) - Date.parse(a.since ?? a.seenAt))[0]

export const chipForProject = (view: ChipView, ticket: string, now: Date): Chip => {
  const waiting = view.pending.filter((commit) => commit.yours?.project === ticket).length
  if (waiting > 0) return { kind: 'waiting', text: waiting === 1 ? WAITING : `${WAITING} · ${waiting} commits` }
  const shipped = newest(view.shipped.filter((entry) => entry.yours?.project === ticket && now.getTime() - Date.parse(entry.since ?? entry.seenAt) < SHIPPED_CHIP_MS))
  return shipped ? shippedChip(shipped, now) : null
}

export interface DeployedOutcome {
  at: string
  commits: readonly PendingCommit[]
  checks: Record<string, Check>
  projects: readonly YoursProject[]
  repo: string
}

// What just went out is nothing to deploy any more; only what the machine proved is called in production.
export const afterDeployed = (store: DeployStore, { at, commits, checks, projects, repo }: DeployedOutcome): DeployStore => {
  const known = new Set([...store.watched.map((entry) => entry.sha), ...store.shipped.map((entry) => entry.sha)])
  const added = commits.filter((commit) => !known.has(commit.sha) && yoursOf(commit, projects, repo) !== null).map((commit) => ({ sha: commit.sha, pr: commit.pr, tickets: commit.tickets, title: commit.title, since: at }))
  const watching = { ...store, watched: [...store.watched, ...added], list: { at, force: false, outcome: 'nothing' as const, commits: [] }, forceList: null }
  const proved = watching.watched.filter((entry) => checks[entry.sha]?.inProd === true)
  return {
    ...watching,
    watched: watching.watched.filter((entry) => !proved.includes(entry)),
    shipped: [...store.shipped.filter((entry) => !proved.some((one) => one.sha === entry.sha)), ...proved.map((entry) => ({ sha: entry.sha, pr: entry.pr, tickets: entry.tickets, title: entry.title, since: checks[entry.sha]?.since ?? null, seenAt: at }))],
  }
}

// The time a project shows for the same deploy, once the machine proved one of its commits.
export const deployedAt = (record: Pick<DeployRecord, 'commits'>, shipped: readonly Shipped[]): string | null => {
  const shas = new Set(record.commits.map((commit) => commit.sha))
  return shipped.find((entry) => entry.since !== null && shas.has(entry.sha))?.since ?? null
}

interface Head {
  head: string | null
  upstream: string | null
  changed: string[] | null
}

// No commit made, no push: lifecycle posts to Slack only after its commit, so nothing went out anywhere.
export const leftAsItWas = ({ before, fetched, after }: { before?: Head; fetched?: string | null; after?: Head }): boolean =>
  Boolean(before && after && fetched && before.head && after.head === before.head && after.upstream === fetched && after.changed?.length === 0)

export const wouldFail = (store: Pick<DeployStore, 'ready'>): string | null => (store.ready && !store.ready.ok ? `Deploy would fail: ${store.ready.reason ?? 'the machine is not ready'}` : null)

export const DEFAULT_MESSAGE = 'deploy anchor to production'
const COMMIT_SHA = /^[0-9a-f]{7,40}$/

export interface DeployRequest {
  message: string
  force: boolean
  commits: string[]
}

export const deployRequestFrom = (raw: unknown): DeployRequest | { problem: string } => {
  const given = isObject(raw) ? raw : {}
  if (given.confirm !== 'deploy') return { problem: 'Type the word deploy to confirm' }
  const commits = strings(given.commits)
  if (commits.length === 0 || commits.length !== (given.commits as unknown[]).length || !commits.every((sha) => COMMIT_SHA.test(sha))) return { problem: 'There is no list of commits to deploy. Press Refresh first.' }
  const message = (text(given.message) ? given.message.trim() : '') || DEFAULT_MESSAGE
  if (message.startsWith('-') || /[\u0000-\u001f]/.test(message) || message.length > 200) return { problem: 'The message cannot start with - and must fit on one line' }
  return { message, force: given.force === true, commits }
}

export type ShownList = Omit<ListRecord, 'commits'> & { commits: ShownCommit[] }

export interface DeployView {
  settings: DeploySettings | null
  machine: { name: string; state: 'ok' | 'offline' | 'checking' | 'missing'; detail: string }
  machines: string[]
  problem: string | null
  running: { kind: 'dry' | 'deploy'; force: boolean; startedAt: string; step: string } | null
  count: number
  list: ShownList | null
  forceList: ShownList | null
  last: Attempt | null
  freeze: { on: boolean; at: string } | null
  ready: Ready | null
  shipped: ShownShipped[]
  deploys: DeployRecord[]
  repo: string
}

export const ticketUrl = (ticket: string) => `https://linear.app/sayanchor/issue/${ticket}`
export const prUrl = (repo: string, number: number) => `https://github.com/${repo}/pull/${number}`
export const PRODUCTION_STATUS = 'https://anchor-billing.slack.com/app_redirect?channel=production-status'
