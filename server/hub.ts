import { createHash } from 'node:crypto'
import { carriesMergedParent as carriesParent, type Compared } from '../src/hub/mergedParent.ts'
import { shownTestPr } from '../src/hub/devtest.ts'
import { childrenToReopen, closesState, type LinearChild, openChildren } from '../src/hub/keepChildrenOpen.ts'
import path from 'node:path'
import { events, readMergesWith } from './events.ts'
import { mergedTickets } from '../src/factory/measures.ts'
import { attachedTo } from './attachedPrs.ts'
import {
  type Approval,
  type Hub,
  type HubPr,
  type HubProject,
  type TeamPr,
  type HubTicket,
  type LocalReview,
  isBugLabel,
  mentionsTicket,
  NO_LOCAL,
  ownStatus,
  prFromUrl,
  TICKET_ID,
  type BugDetail,
  bugDetailOf,
  LINEAR_FILE_PATH,
  withParentsAndStatus,
} from '../src/hub/hub.ts'
import { openAsks } from '../src/review/threads'
import { emptyReview, type ReviewState } from '../src/review/types'
import { currentRun } from './claude.ts'
import { olderPages, searchField, type SearchPage } from './searchPages.ts'
import { DATA_DIR, githubToken, HttpError, readJson, writeJson } from './store.ts'
import { bump } from './topics.ts'
import { openReopened } from './reopenStore.ts'
import type { SeenBug } from '../src/factory/reopen.ts'
import type { TicketFacts } from '../src/factory/trackPr.ts'

const CONFIG_FILE = path.join(DATA_DIR, 'config.json')
const PROJECTS_FILE = path.join(DATA_DIR, 'projects.json')
const HUB_TTL_MS = 60_000
const REPO = /^[\w.-]+\/[\w.-]+$/
const OWNER_ONLY = 0o600

interface Config {
  linearApiKey?: string
  qaCreators?: { id: string; name: string }[]
  devtestMailbox?: { user: string; appPassword: string }
}

interface StoredProjects {
  projects: { ticket: string; addedAt: string }[]
}

const readConfig = async (): Promise<Config> => ((await readJson(CONFIG_FILE)) as Config | null) ?? {}
export const readProjects = async (): Promise<StoredProjects> => ((await readJson(PROJECTS_FILE)) as StoredProjects | null) ?? { projects: [] }

let cached: { at: number; hub: Hub } | null = null
let loading: Promise<Hub> | null = null
let keptFrom: Promise<KeptHub | null> | null = null
// Readings are numbered as they begin. One that began before a newer answer, or before the list of projects changed, is not kept.
let begun = 0
let keepFrom = 0
const forgetHub = () => {
  keepFrom = begun + 1
  cached = null
  keptFrom = Promise.resolve(null)
  loading = null
}

const linearRequest = async <T>(key: string, query: string, variables: Record<string, unknown>, extraHeaders: Record<string, string> = {}): Promise<T> => {
  const response = await fetch('https://api.linear.app/graphql', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: key, ...extraHeaders },
    body: JSON.stringify({ query, variables }),
  })
  const payload = (await response.json().catch(() => null)) as { data?: T; errors?: { message: string }[] } | null
  if (response.status === 401 || response.status === 403) throw new Error('Linear rejected the API key')
  if (!response.ok || !payload?.data) throw new Error(payload?.errors?.[0]?.message ?? `Linear answered ${response.status}`)
  return payload.data
}

const MAILBOX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export const devtestMailbox = async (): Promise<{ user: string; appPassword: string } | null> => (await readConfig()).devtestMailbox ?? null

export const devtestMailboxView = async () => {
  const saved = await devtestMailbox()
  return { user: saved?.user ?? '', saved: saved !== null }
}

export const saveDevtestMailbox = async (body: Record<string, unknown>) => {
  const config = await readConfig()
  if (body.clear === true) {
    const { devtestMailbox: _removed, ...rest } = config
    await writeJson(CONFIG_FILE, rest, OWNER_ONLY)
    return devtestMailboxView()
  }
  const user = typeof body.user === 'string' ? body.user.trim() : ''
  if (!MAILBOX.test(user)) throw new HttpError(400, 'Enter the mailbox address, like agent@company.com')
  const typed = typeof body.appPassword === 'string' ? body.appPassword.replace(/\s+/g, '') : ''
  const appPassword = typed || config.devtestMailbox?.appPassword || ''
  if (!appPassword) throw new HttpError(400, 'Enter the app password of that mailbox')
  await writeJson(CONFIG_FILE, { ...config, devtestMailbox: { user, appPassword } }, OWNER_ONLY)
  return devtestMailboxView()
}

export const commentsByOthers = async (ticket: string): Promise<{ who: string; at: string; text: string }[]> => {
  const key = (await readConfig()).linearApiKey
  if (!key) throw new Error('Linear is not connected')
  const data = await linearRequest<{ viewer: { id: string }; issue: { comments: { nodes: { body: string; createdAt: string; user: { id: string; name: string } | null }[] } } | null }>(
    key,
    'query($id: String!) { viewer { id } issue(id: $id) { comments(first: 100) { nodes { body createdAt user { id name } } } } }',
    { id: ticket },
  )
  return (data.issue?.comments.nodes ?? []).filter((comment) => comment.user && comment.user.id !== data.viewer.id).map((comment) => ({ who: comment.user?.name ?? 'Someone', at: comment.createdAt, text: comment.body }))
}

export const qaCreatorIds = async (): Promise<string[]> => ((await readConfig()).qaCreators ?? []).map((user) => user.id)

export const qaSettings = async (): Promise<{ chosen: { id: string; name: string }[]; users: { id: string; name: string }[] }> => {
  const config = await readConfig()
  const chosen = config.qaCreators ?? []
  if (!config.linearApiKey) return { chosen, users: [] }
  const { users } = await linearRequest<{ users: { nodes: { id: string; name: string; active: boolean }[] } }>(config.linearApiKey, 'query { users(first: 250) { nodes { id name active } } }', {})
  return { chosen, users: users.nodes.filter((user) => user.active).map(({ id, name }) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name)) }
}

export const saveQaCreators = async (body: Record<string, unknown>) => {
  const ids = Array.isArray(body.ids) ? body.ids.filter((id): id is string => typeof id === 'string') : null
  if (!ids) throw new HttpError(400, 'ids must be a list of Linear user ids')
  const { users } = await qaSettings()
  const chosen = users.filter((user) => ids.includes(user.id))
  if (chosen.length !== new Set(ids).size) throw new HttpError(400, 'Some of those people are not active Linear users')
  await writeJson(CONFIG_FILE, { ...(await readConfig()), qaCreators: chosen }, OWNER_ONLY)
  return qaSettings()
}

export const publicConfig = async () => ({ linear: Boolean((await readConfig()).linearApiKey) })

export const saveLinearKey = async (value: unknown) => {
  if (typeof value !== 'string') throw new HttpError(400, 'linearApiKey must be text')
  const key = value.trim()
  const config = await readConfig()
  if (key === '') {
    const { linearApiKey: _removed, ...rest } = config
    await writeJson(CONFIG_FILE, rest, OWNER_ONLY)
    forgetHub()
    return { linear: false, name: null }
  }
  let name: string
  try {
    name = (await linearRequest<{ viewer: { name: string } }>(key, 'query { viewer { name } }', {})).viewer.name
  } catch (error) {
    throw new HttpError(400, `Key not saved: ${error instanceof Error ? error.message : String(error)}`)
  }
  await writeJson(CONFIG_FILE, { ...config, linearApiKey: key }, OWNER_ONLY)
  forgetHub()
  return { linear: true, name }
}

const requireTicket = (value: unknown): string => {
  const ticket = String(value ?? '').trim().toUpperCase()
  if (!TICKET_ID.test(ticket)) throw new HttpError(400, 'Enter a ticket id like ANCR-1234')
  return ticket
}

export const addProject = async (value: unknown) => {
  const ticket = requireTicket(value)
  const stored = await readProjects()
  if (!stored.projects.some((project) => project.ticket === ticket)) {
    await writeJson(PROJECTS_FILE, { projects: [...stored.projects, { ticket, addedAt: new Date().toISOString() }] })
  }
  forgetHub()
  return loadHub(true)
}

export const assignTicketToMe = async (ticket: string): Promise<boolean> => {
  const key = (await readConfig()).linearApiKey
  if (!key) return false
  const { viewer } = await linearRequest<{ viewer: { id: string } }>(key, 'query { viewer { id } }', {})
  const { issueUpdate } = await linearRequest<{ issueUpdate: { success: boolean } }>(key, 'mutation($id: String!, $assignee: String!) { issueUpdate(id: $id, input: { assigneeId: $assignee }) { success } }', { id: requireTicket(ticket), assignee: viewer.id })
  return issueUpdate.success
}

export const assignTicket = async (ticket: string, person: string): Promise<string> => {
  if (!TICKET_ID.test(ticket)) throw new HttpError(400, 'Enter a ticket id like ANCR-1234')
  const key = (await readConfig()).linearApiKey
  if (!key) throw new HttpError(409, 'Add a Linear key in Settings first')
  const { users } = await linearRequest<{ users: { nodes: { id: string; name: string }[] } }>(key, 'query { users(first: 250, filter: { active: { eq: true } }) { nodes { id name } } }', {})
  const found = users.nodes.filter((user) => user.name.trim().toLowerCase() === person.trim().toLowerCase())
  if (found.length !== 1) throw new HttpError(409, `Linear has ${found.length === 0 ? 'nobody' : 'more than one person'} called ${person}`)
  const { issue } = await linearRequest<{ issue: { id: string } | null }>(key, 'query($id: String!) { issue(id: $id) { id } }', { id: ticket })
  if (!issue) throw new HttpError(404, `${ticket} was not found in Linear`)
  const { issueUpdate } = await linearRequest<{ issueUpdate: { success: boolean } }>(key, 'mutation($id: String!, $assignee: String!) { issueUpdate(id: $id, input: { assigneeId: $assignee }) { success } }', { id: issue.id, assignee: found[0].id })
  if (!issueUpdate.success) throw new HttpError(502, `Linear did not assign ${ticket}`)
  events.note({ type: 'ticket.assigned', ticket, where: 'linear', text: `Assigned ${ticket} to ${found[0].name}` })
  return `assigned to ${found[0].name}`
}

export const ensureProjectFor = async (ticket: string): Promise<'added' | 'already'> => {
  const hub = await loadHub(false)
  if (hub.projects.some((project) => project.ticket === ticket || project.tickets.some((entry) => entry.id === ticket))) return 'already'
  await addProject(ticket)
  return 'added'
}

export const orderProjects = async (value: unknown) => {
  const wanted = Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === 'string') : []
  const stored = await readProjects()
  const position = (ticket: string) => {
    const at = wanted.indexOf(ticket)
    return at < 0 ? wanted.length : at
  }
  const projects = [...stored.projects].sort((left, right) => position(left.ticket) - position(right.ticket))
  await writeJson(PROJECTS_FILE, { ...stored, projects })
  keepFrom = begun + 1
  if (cached) cached = { ...cached, hub: { ...cached.hub, projects: [...cached.hub.projects].sort((left, right) => position(left.ticket) - position(right.ticket)) } }
  else keptFrom = null
  return { order: projects.map((project) => project.ticket) }
}

export const removeProject = async (value: unknown) => {
  const ticket = requireTicket(value)
  const stored = await readProjects()
  await writeJson(PROJECTS_FILE, { projects: stored.projects.filter((project) => project.ticket !== ticket) })
  forgetHub()
  return loadHub(true)
}

// Puts an archived project back where it was in the list.
export const restoreProject = async (project: { ticket: string; addedAt: string }, position: number): Promise<void> => {
  const stored = await readProjects()
  if (!stored.projects.some((entry) => entry.ticket === project.ticket)) {
    await writeJson(PROJECTS_FILE, { ...stored, projects: stored.projects.toSpliced(position, 0, project) })
  }
  forgetHub()
}

interface LinearIssue {
  identifier: string
  title: string
  url: string
  state: { name: string; type: string }
  attachments: { nodes: { url: string }[] }
  labels?: { nodes: { name: string }[] }
  assignee?: { name: string } | null
  creator?: { id?: string; name: string } | null
  createdAt?: string
  children?: { nodes: LinearIssue[] }
}

const ISSUE_FIELDS = 'identifier title url createdAt state { name type } labels { nodes { name } } assignee { name } creator { id name } attachments(first: 100) { nodes { url } }'
const ISSUE_QUERY = `query($id: String!) { issue(id: $id) { ${ISSUE_FIELDS} children(first: 100) { nodes { ${ISSUE_FIELDS} children(first: 50) { nodes { ${ISSUE_FIELDS} } } } } } }`

interface TicketSource extends Omit<HubTicket, 'prs'> {
  links: { repo: string; number: number }[]
}

const withDescendants = (issue: LinearIssue, parent: string | null): { issue: LinearIssue; parent: string | null }[] => [
  { issue, parent },
  ...(issue.children?.nodes ?? []).flatMap((child) => withDescendants(child, issue.identifier)),
]

export const ticketsFromLinear = (issue: LinearIssue): TicketSource[] =>
  withDescendants(issue, null).map(({ issue: entry, parent }) => {
    const labels = (entry.labels?.nodes ?? []).map((label) => label.name)
    return {
      id: entry.identifier,
      title: entry.title,
      state: entry.state.name,
      stateType: entry.state.type,
      url: entry.url,
      labels,
      bug: labels.some(isBugLabel),
      assignee: entry.assignee?.name ?? null,
      creator: entry.creator?.name ?? null,
      creatorId: entry.creator?.id ?? null,
      createdAt: entry.createdAt ?? null,
      parent,
      links: entry.attachments.nodes.flatMap((attachment) => {
        const link = prFromUrl(attachment.url)
        return link && REPO.test(link.repo) ? [link] : []
      }),
    }
  })

const BUG_FIELDS = 'identifier title description url createdAt state { name type } assignee { name } creator { id name } labels { nodes { name } } parent { identifier } attachments { nodes { url } }'

interface LinearBug {
  identifier: string
  title: string
  description: string | null
  url: string
  createdAt: string
  state: { name: string; type: string }
  assignee: { name: string } | null
  creator: { id: string; name: string } | null
  labels: { nodes: { name: string }[] }
  parent: { identifier: string } | null
  attachments: { nodes: { url: string }[] }
}

// Every bug ticket of the workspace made since then, whoever made it. Null without a Linear key.
export const bugsSince = async (since: string): Promise<SeenBug[] | null> => {
  const key = (await readConfig()).linearApiKey
  if (!key) return null
  const { issues } = await linearRequest<{ issues: { nodes: LinearBug[] } }>(key, `query($since: DateTimeOrDuration!) { issues(first: 100, filter: { createdAt: { gt: $since }, labels: { some: { name: { containsIgnoreCase: "bug" } } } }) { nodes { ${BUG_FIELDS} } } }`, { since })
  return issues.nodes
    .filter((bug) => bug.labels.nodes.some((label) => isBugLabel(label.name)))
    .map((bug) => ({
      id: bug.identifier, title: bug.title, description: bug.description ?? '', url: bug.url, createdAt: bug.createdAt, state: bug.state.name, stateType: bug.state.type, assignee: bug.assignee?.name ?? null, creator: bug.creator?.name ?? null, creatorId: bug.creator?.id ?? null,
      labels: bug.labels.nodes.map((label) => label.name), parent: bug.parent?.identifier ?? null, prs: [], links: bug.attachments.nodes.flatMap((attachment) => prFromUrl(attachment.url) ?? []),
    }))
}

const TICKET_CODE = /^[A-Z][A-Z0-9]*-\d+$/
export const eachTicket = async <T>(tickets: readonly string[], fields: string): Promise<Record<string, T>> => {
  const key = (await readConfig()).linearApiKey
  const asked = [...new Set(tickets)].filter((ticket) => TICKET_CODE.test(ticket)).slice(0, 50)
  if (!key || asked.length === 0) return {}
  const data = await linearRequest<Record<string, T | null>>(key, `query { ${asked.map((ticket, at) => `t${at}: issue(id: "${ticket}") { ${fields} }`).join(' ')} }`, {})
  return Object.fromEntries(asked.flatMap((ticket, at) => (data[`t${at}`] ? [[ticket, data[`t${at}`] as T]] : [])))
}

export const closedTimes = async (tickets: readonly string[]): Promise<Record<string, string | null>> =>
  Object.fromEntries(Object.entries(await eachTicket<{ completedAt: string | null }>(tickets, 'completedAt')).map(([ticket, { completedAt }]) => [ticket, completedAt]))

export const ticketsNow = async (tickets: readonly string[]): Promise<Record<string, { state: string; stateType: string }>> =>
  Object.fromEntries(Object.entries(await eachTicket<{ state: { name: string; type: string } }>(tickets, 'state { name type }')).map(([ticket, { state }]) => [ticket, { state: state.name, stateType: state.type }]))

export const loadTickets = async (ticket: string): Promise<TicketSource[] | null> => {
  const key = (await readConfig()).linearApiKey
  if (!key) return null
  const { issue } = await linearRequest<{ issue: LinearIssue | null }>(key, ISSUE_QUERY, { id: ticket })
  return issue ? ticketsFromLinear(issue) : null
}

export const linearStates = async (ticket: string): Promise<{ name: string; type: string }[] | null> => {
  const key = (await readConfig()).linearApiKey
  if (!key) return null
  const { issue } = await linearRequest<{ issue: { team: { states: { nodes: { name: string; type: string }[] } } } | null }>(key, 'query($id: String!) { issue(id: $id) { team { states { nodes { name type } } } } }', { id: ticket })
  return issue?.team.states.nodes ?? null
}

export const ticketStateOf = async (ticket: string): Promise<string | null> => {
  const key = (await readConfig()).linearApiKey
  if (!key || !TICKET_ID.test(ticket)) return null
  const { issue } = await linearRequest<{ issue: { state: { name: string } } | null }>(key, 'query($id: String!) { issue(id: $id) { state { name } } }', { id: ticket })
  return issue?.state.name ?? null
}

export const setTicketState = async (ticket: string, stateName: string, about: Record<string, string> = {}): Promise<string> => {
  if (!TICKET_ID.test(ticket)) throw new HttpError(400, 'Enter a ticket id like ANCR-1234')
  const key = (await readConfig()).linearApiKey
  if (!key) throw new HttpError(409, 'Add a Linear key in Settings first')
  const { issue } = await linearRequest<{ issue: { id: string; state: { name: string }; team: { states: { nodes: { id: string; name: string; type: string }[] } } } | null }>(
    key,
    'query($id: String!) { issue(id: $id) { id state { name } team { states { nodes { id name type } } } } }',
    { id: ticket },
  )
  if (!issue) throw new HttpError(404, `${ticket} was not found in Linear`)
  const target = issue.team.states.nodes.find((state) => state.name.toLowerCase() === stateName.trim().toLowerCase())
  if (!target) throw new HttpError(400, `${ticket} has no state "${stateName}". Its states: ${issue.team.states.nodes.map((state) => state.name).join(', ')}`)
  if (issue.state.name === target.name) return `${ticket} was already ${target.name}`
  const openBefore = closesState(target.type) ? openChildren(await subTickets(key, ticket)) : []
  if (!(await moveIssue(key, issue.id, target.id))) throw new HttpError(502, `Linear did not move ${ticket}`)
  events.note({ type: 'ticket.moved', ticket, where: 'linear', text: `Moved ${ticket} to ${target.name}`, data: { ...about, from: issue.state.name, to: target.name }, undo: { kind: 'ticket-state', data: { ticket, from: issue.state.name, to: target.name } } })
  const moved = `${ticket}: ${issue.state.name} → ${target.name}`
  if (openBefore.length === 0) return moved
  const kept = await keepChildrenOpen(key, ticket, openBefore)
  return kept.length > 0 ? `${moved} · Linear closed ${kept.join(', ')} with it; moved back` : moved
}

events.onUndo('ticket-state', async ({ ticket, from, to }) => {
  const key = (await readConfig()).linearApiKey
  if (!key) throw new HttpError(409, 'Add a Linear key in Settings first')
  const { issue } = await linearRequest<{ issue: { state: { name: string } } | null }>(key, 'query($id: String!) { issue(id: $id) { state { name } } }', { id: ticket })
  if (issue && issue.state.name !== to) throw new HttpError(409, `${ticket} is ${issue.state.name} now, not ${to}, so the move was not undone`)
  return setTicketState(ticket, from)
})

const moveIssue = async (key: string, id: string, stateId: string): Promise<boolean> =>
  (await linearRequest<{ issueUpdate: { success: boolean } }>(key, 'mutation($id: String!, $stateId: String!) { issueUpdate(id: $id, input: { stateId: $stateId }) { success } }', { id, stateId })).issueUpdate.success

interface ChildNode extends LinearChild {
  children?: { nodes: LinearChild[] }
}

const subTickets = async (key: string, ticket: string): Promise<LinearChild[]> => {
  const child = 'id identifier state { id name type }'
  const { issue } = await linearRequest<{ issue: { children: { nodes: ChildNode[] } } | null }>(key, `query($id: String!) { issue(id: $id) { children(first: 100) { nodes { ${child} children(first: 100) { nodes { ${child} } } } } } }`, { id: ticket })
  return (issue?.children.nodes ?? []).flatMap(({ children, ...node }) => [node, ...(children?.nodes ?? [])])
}

const REOPEN_CHECKS_MS = [1000, 1000, 2000, 4000]

const keepChildrenOpen = async (key: string, ticket: string, openBefore: LinearChild[]): Promise<string[]> => {
  const kept = new Map<string, string>()
  for (const wait of REOPEN_CHECKS_MS) {
    await new Promise((resolve) => setTimeout(resolve, wait))
    const reopen = childrenToReopen(openBefore, await subTickets(key, ticket))
    for (const child of reopen) {
      if (await moveIssue(key, child.id, child.stateId)) kept.set(child.identifier, `${child.identifier} (back to ${child.stateName})`)
      else console.error(`[pr-review] could not move ${child.identifier} back to ${child.stateName}`)
    }
  }
  return [...kept.values()]
}

export const postTicketComment = async (ticket: string, body: string): Promise<string> => {
  if (!TICKET_ID.test(ticket)) throw new HttpError(400, 'Enter a ticket id like ANCR-1234')
  if (!body.trim()) throw new HttpError(400, 'The comment is empty')
  const key = (await readConfig()).linearApiKey
  if (!key) throw new HttpError(409, 'Add a Linear key in Settings first')
  const { issue } = await linearRequest<{ issue: { id: string } | null }>(key, 'query($id: String!) { issue(id: $id) { id } }', { id: ticket })
  if (!issue) throw new HttpError(404, `${ticket} was not found in Linear`)
  const { commentCreate } = await linearRequest<{ commentCreate: { success: boolean; comment: { url: string } | null } }>(
    key,
    'mutation($issueId: String!, $body: String!) { commentCreate(input: { issueId: $issueId, body: $body }) { success comment { url } } }',
    { issueId: issue.id, body },
  )
  if (!commentCreate.success) throw new HttpError(502, `Linear did not add the comment to ${ticket}`)
  events.note({ type: 'ticket.commented', ticket, where: 'linear', text: `Commented on ${ticket}`, url: commentCreate.comment?.url })
  return commentCreate.comment?.url ? `Commented on ${ticket}: ${commentCreate.comment.url}` : `Commented on ${ticket}`
}

const MOVES_AFTER_DEV_TEST = ['Ready for QA', 'Done']

export const moveProjectTicket = async (project: string, body: Record<string, unknown>): Promise<{ moved: string }> => {
  const ticket = typeof body.ticket === 'string' ? body.ticket.trim().toUpperCase() : ''
  const state = MOVES_AFTER_DEV_TEST.find((name) => name === body.state)
  if (!state) throw new HttpError(400, `Move only to ${MOVES_AFTER_DEV_TEST.join(' or ')}`)
  const owner = (await loadHub(false)).projects.find((candidate) => candidate.ticket === project)
  if (!owner?.tickets.some((candidate) => candidate.id === ticket)) throw new HttpError(400, `${ticket} is not a ticket of ${project}`)
  const moved = await setTicketState(ticket, state)
  await loadHub(true).catch(() => undefined)
  return { moved }
}

interface LinearBugDetail {
  identifier: string
  title: string
  url: string
  description: string | null
  createdAt: string
  state: { name: string }
  creator: { name: string } | null
  assignee: { name: string } | null
  comments: { nodes: { id: string; body: string; createdAt: string; user: { name: string } | null; parent: { id: string } | null }[] }
}

const BUG_QUERY = 'query($id: String!) { issue(id: $id) { identifier title url description createdAt state { name } creator { name } assignee { name } comments(first: 100) { nodes { id body createdAt user { name } parent { id } } } } }'

export const loadBugDetail = async (id: string): Promise<BugDetail | null> => {
  if (!TICKET_ID.test(id)) throw new HttpError(400, 'Enter a ticket id like ANCR-1234')
  const key = (await readConfig()).linearApiKey
  if (!key) return null
  const { issue } = await linearRequest<{ issue: LinearBugDetail | null }>(key, BUG_QUERY, { id })
  return issue ? bugDetailOf(issue) : null
}

interface LinearTrackIssue {
  identifier: string
  title: string
  url: string
  state: { name: string; type: string }
  labels: { nodes: { name: string }[] }
  parent: { identifier: string; title: string } | null
  relations: { nodes: { type: string; relatedIssue: { identifier: string; title: string } | null }[] }
  inverseRelations: { nodes: { type: string; issue: { identifier: string; title: string } | null }[] }
}

const TRACK_QUERY = 'query($id: String!) { issue(id: $id) { identifier title url state { name type } labels { nodes { name } } parent { identifier title } relations(first: 50) { nodes { type relatedIssue { identifier title } } } inverseRelations(first: 50) { nodes { type issue { identifier title } } } } }'

// Read only: what the Track sheet shows of a ticket, with the tickets Linear relates to it either way.
export const loadTicketFacts = async (id: string): Promise<TicketFacts | null> => {
  if (!TICKET_ID.test(id)) throw new HttpError(400, 'Enter a ticket id like ANCR-1234')
  const key = (await readConfig()).linearApiKey
  if (!key) throw new HttpError(409, 'Add a Linear key in Settings first')
  const { issue } = await linearRequest<{ issue: LinearTrackIssue | null }>(key, TRACK_QUERY, { id })
  if (!issue) return null
  const related = [
    ...issue.relations.nodes.flatMap((relation) => (relation.relatedIssue ? [relation.relatedIssue] : [])),
    ...issue.inverseRelations.nodes.flatMap((relation) => (relation.issue ? [relation.issue] : [])),
  ]
  return {
    id: issue.identifier,
    title: issue.title,
    state: issue.state.name,
    stateType: issue.state.type,
    url: issue.url,
    labels: issue.labels.nodes.map((label) => label.name),
    parent: issue.parent ? { id: issue.parent.identifier, title: issue.parent.title } : null,
    related: [...new Map(related.map((entry) => [entry.identifier, { id: entry.identifier, title: entry.title }])).values()],
  }
}

const SHOWABLE = /^(image\/(png|jpeg|gif|webp)|video\/(mp4|webm|quicktime))$/

export const loadBugFile = async (filePath: string): Promise<{ type: string; body: Buffer }> => {
  if (!LINEAR_FILE_PATH.test(filePath)) throw new HttpError(400, 'Not a Linear file')
  const key = (await readConfig()).linearApiKey
  if (!key) throw new HttpError(409, 'Linear is not connected')
  const response = await fetch(`https://uploads.linear.app${filePath}`, { headers: { Authorization: key } })
  const type = (response.headers.get('content-type') ?? '').split(';')[0].trim()
  if (!response.ok) throw new HttpError(502, `Linear answered ${response.status} for the file`)
  if (!SHOWABLE.test(type)) throw new HttpError(415, 'Only pictures and videos are shown here')
  return { type, body: Buffer.from(await response.arrayBuffer()) }
}

export const linearPeople = async (): Promise<string[] | null> => {
  const key = (await readConfig()).linearApiKey
  if (!key) return null
  const { users } = await linearRequest<{ users: { nodes: { name: string }[] } }>(key, 'query { users(first: 250, filter: { active: { eq: true } }) { nodes { name } } }', {})
  return [...new Set(users.nodes.map((user) => user.name.trim()).filter(Boolean))].sort((left, right) => left.localeCompare(right))
}

interface GithubPrNode {
  number: number
  title: string
  url: string
  state: 'OPEN' | 'CLOSED' | 'MERGED'
  isDraft: boolean
  mergedAt: string | null
  baseRefName: string
  headRefName: string
  headRefOid: string
  additions: number
  deletions: number
  author: { login: string } | null
  repository: { nameWithOwner: string }
  timelineItems?: { nodes: ({ oldBase?: string; newBase?: string } | null)[] } | null
}

const movedOffRefOf = (node: GithubPrNode): string | null => {
  const moved = node.timelineItems?.nodes[0]
  return moved?.oldBase && moved.newBase === node.baseRefName ? moved.oldBase : null
}

export const chunksOf = <T>(items: T[], size: number): T[][] =>
  Array.from({ length: Math.ceil(items.length / size) }, (_, position) => items.slice(position * size, (position + 1) * size))

const inBatches = async <T, R>(items: T[], size: number, run: (item: T) => Promise<R>): Promise<R[]> => {
  const results: R[] = []
  for (const group of chunksOf(items, size)) results.push(...(await Promise.all(group.map(run))))
  return results
}

const PR_FRAGMENT =
  'fragment F on PullRequest { number title url state isDraft mergedAt baseRefName headRefName headRefOid additions deletions author { login } repository { nameWithOwner } timelineItems(last: 1, itemTypes: [AUTOMATIC_BASE_CHANGE_SUCCEEDED_EVENT]) { nodes { ... on AutomaticBaseChangeSucceededEvent { oldBase newBase } } } }'

const RETRYABLE = new Set([502, 503, 504])

export const githubGraphql = async <T>(query: string, attempt = 1): Promise<T> => {
  const response = await fetch('https://api.github.com/graphql', {
    method: 'POST',
    headers: { Authorization: `Bearer ${await githubToken()}`, 'Content-Type': 'application/json', 'User-Agent': 'pr-review-local' },
    body: JSON.stringify({ query }),
  })
  if (RETRYABLE.has(response.status) && attempt < 3) {
    await new Promise((resolve) => setTimeout(resolve, 400 * attempt))
    return githubGraphql<T>(query, attempt + 1)
  }
  const payload = (await response.json().catch(() => null)) as { data?: T; errors?: { message: string }[] } | null
  if (!payload?.data) throw new Error(payload?.errors?.[0]?.message ?? `GitHub answered ${response.status}`)
  return payload.data
}

export const githubRest = async <T>(apiPath: string): Promise<T> => {
  const response = await fetch(`https://api.github.com${apiPath}`, {
    headers: {
      Authorization: `Bearer ${await githubToken()}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'pr-review-local',
    },
  })
  if (!response.ok) throw new Error(`GitHub answered ${response.status} for ${apiPath}`)
  return (await response.json()) as T
}

const SEARCHES_PER_QUERY = 8
const PULLS_PER_QUERY = 40

const titleSearch = (defaultRepo: string, ticket: Pick<TicketSource, 'id'>) => `repo:${defaultRepo} is:pr author:@me in:title ${ticket.id}`

export const prQueries = (defaultRepo: string, tickets: TicketSource[]): string[] => {
  const searches = tickets.map((ticket, position) => `s${position}: ${searchField(titleSearch(defaultRepo, ticket), '...F')}`)
  const byRepo = new Map<string, Set<number>>()
  for (const link of tickets.flatMap((ticket) => ticket.links)) byRepo.set(link.repo, (byRepo.get(link.repo) ?? new Set()).add(link.number))
  const lookups = [...byRepo].flatMap(([repo, numbers]) => {
    const [owner, name] = repo.split('/')
    return chunksOf([...numbers], PULLS_PER_QUERY).map((group, position) => {
      const pulls = group.map((number) => `p${number}: pullRequest(number: ${number}) { ...F }`)
      return `r${position}: repository(owner: ${JSON.stringify(owner)}, name: ${JSON.stringify(name)}) { ${pulls.join(' ')} }`
    })
  })
  return [...chunksOf(searches, SEARCHES_PER_QUERY).map((group) => group.join(' ')), ...lookups].map(
    (body, position) => `query { ${position === 0 ? 'viewer { login } ' : ''}${body} } ${PR_FRAGMENT}`,
  )
}

const keepInto = (found: Map<string, GithubPrNode>) => (node: unknown) => {
  const pr = node as GithubPrNode | null
  if (pr && typeof pr.number === 'number') found.set(`${pr.repository.nameWithOwner}#${pr.number}`, pr)
}

const fetchAllPrs = async (defaultRepo: string, tickets: TicketSource[]): Promise<{ viewer: string; prs: Map<string, GithubPrNode> }> => {
  const answers = await inBatches(prQueries(defaultRepo, tickets), 4, (query) => githubGraphql<Record<string, unknown>>(query))
  const found = new Map<string, GithubPrNode>()
  const keep = keepInto(found)
  for (const data of answers) {
    for (const [alias, value] of Object.entries(data)) {
      if (alias.startsWith('s') && value) {
        const page = value as SearchPage<GithubPrNode>
        page.nodes.forEach(keep)
        // One ticket can have more than a hundred PRs.
        const older = await olderPages(page, async (after) => (await githubGraphql<{ search: SearchPage<GithubPrNode> }>(`query { ${searchField(titleSearch(defaultRepo, tickets[Number(alias.slice(1))]), '...F', after)} } ${PR_FRAGMENT}`)).search)
        older.forEach(keep)
      }
      if (alias.startsWith('r')) Object.values((value as Record<string, unknown> | null) ?? {}).forEach(keep)
    }
  }
  return { viewer: (answers[0]?.viewer as { login: string }).login, prs: found }
}

interface KnownPrs {
  fullAt: number
  syncedAt: number
  ticketIds: string
  links: string[]
  viewer: string
  prs: Map<string, GithubPrNode>
}

const knownPrs = new Map<string, KnownPrs>()
const FULL_LOAD_EVERY_MS = 6 * 60 * 60 * 1000
const CHANGED_OVERLAP_MS = 10 * 60 * 1000
const CHANGED_LIMIT = 100

export const changedQuery = (defaultRepo: string, sinceIso: string, missing: { repo: string; number: number }[]): string => {
  const byRepo = new Map<string, number[]>()
  for (const link of missing) byRepo.set(link.repo, [...(byRepo.get(link.repo) ?? []), link.number])
  const lookups = [...byRepo].map(([repo, numbers], position) => {
    const [owner, name] = repo.split('/')
    return `r${position}: repository(owner: ${JSON.stringify(owner)}, name: ${JSON.stringify(name)}) { ${numbers.slice(0, PULLS_PER_QUERY).map((number) => `p${number}: pullRequest(number: ${number}) { ...F }`).join(' ')} }`
  })
  const search = `changed: search(query: ${JSON.stringify(`repo:${defaultRepo} is:pr author:@me updated:>=${sinceIso}`)}, type: ISSUE, first: ${CHANGED_LIMIT}) { issueCount nodes { ...F } }`
  return `query { ${search} ${lookups.join(' ')} } ${PR_FRAGMENT}`
}

const fetchPrs = async (defaultRepo: string, tickets: TicketSource[], cacheKey: string): Promise<{ viewer: string; prs: GithubPrNode[] }> => {
  const ticketIds = tickets.map((ticket) => ticket.id).sort().join(',')
  const links = tickets.flatMap((ticket) => ticket.links)
  const linked = new Set(links.map((link) => `${link.repo}#${link.number}`))
  const known = knownPrs.get(cacheKey)
  // A PR whose link was taken away, such as by Undo, must leave the project: what is known has it, so everything is read again.
  if (known && known.ticketIds === ticketIds && known.links.every((link) => linked.has(link)) && Date.now() - known.fullAt < FULL_LOAD_EVERY_MS) {
    const startedAt = Date.now()
    const missing = links.filter((link) => {
      const seen = known.prs.get(`${link.repo}#${link.number}`)
      return !seen || (seen.state === 'OPEN' && seen.author?.login !== known.viewer)
    })
    const data = await githubGraphql<Record<string, unknown>>(changedQuery(defaultRepo, new Date(known.syncedAt - CHANGED_OVERLAP_MS).toISOString().slice(0, 19) + 'Z', missing))
    const changed = data.changed as { issueCount: number; nodes: unknown[] }
    if (changed.issueCount <= CHANGED_LIMIT) {
      const fresh = new Map<string, GithubPrNode>()
      const keep = keepInto(fresh)
      changed.nodes.forEach(keep)
      for (const [alias, value] of Object.entries(data)) if (alias.startsWith('r')) Object.values((value as Record<string, unknown> | null) ?? {}).forEach(keep)
      for (const [key, pr] of fresh) {
        if (known.prs.has(key) || linked.has(key) || tickets.some((ticket) => mentionsTicket(pr.title, ticket.id))) known.prs.set(key, pr)
      }
      known.syncedAt = startedAt
      known.links = [...linked]
      return { viewer: known.viewer, prs: [...known.prs.values()] }
    }
  }
  const startedAt = Date.now()
  const loaded = await fetchAllPrs(defaultRepo, tickets)
  knownPrs.set(cacheKey, { fullAt: startedAt, syncedAt: startedAt, ticketIds, links: [...linked], viewer: loaded.viewer, prs: loaded.prs })
  return { viewer: loaded.viewer, prs: [...loaded.prs.values()] }
}

const fileStem = (repo: string, number: number) => path.join(DATA_DIR, `${repo.replace('/', '__')}__${number}`)

interface StoredReview {
  approval?: Approval | null
  target?: unknown
  cycles?: { number: number; sentAt: string | null; finishedAt: string | null; comments?: unknown[]; sections?: unknown[] | null; preparedBy?: 'app' }[]
}

export const readLocal = async (repo: string, number: number): Promise<LocalReview & { hasOrder?: boolean }> => {
  const [review, viewed] = await Promise.all([
    readJson(`${fileStem(repo, number)}.review.json`).catch(() => null) as Promise<StoredReview | null>,
    readJson(`${fileStem(repo, number)}.json`).catch(() => null) as Promise<Record<string, string[]> | null>,
  ])
  if (!review && !viewed) return NO_LOCAL
  return {
    approval: review?.approval ?? null,
    hasSession: Boolean(review?.target),
    cycles: (review?.cycles ?? []).map((cycle) => ({
      number: cycle.number,
      sentAt: cycle.sentAt,
      finishedAt: cycle.finishedAt,
      comments: cycle.sentAt === null ? (cycle.comments?.length ?? 0) : 0,
    })),
    preparedByApp: review?.cycles?.at(-1)?.preparedBy === 'app',
    hasOrder: Array.isArray(review?.cycles?.at(-1)?.sections),
    asks: review?.cycles ? openAsks({ ...emptyReview(), ...(review as unknown as ReviewState) }) : 0,
    viewedLines: Object.values(viewed ?? {}).reduce((sum, keys) => sum + keys.length, 0),
  }
}

const fingerprints = new Map<string, string>()

export const fingerprintOf = async (repo: string, number: number, headSha: string): Promise<string> => {
  const key = `${repo}#${number}@${headSha}`
  const known = fingerprints.get(key)
  if (known) return known
  const hash = createHash('sha256')
  for (let page = 1; page <= 30; page++) {
    const files = await githubRest<{ filename: string; status: string; patch?: string }[]>(`/repos/${repo}/pulls/${number}/files?per_page=100&page=${page}`)
    for (const file of files) hash.update(`${file.filename}\n${file.status}\n${file.patch ?? ''}\n`)
    if (files.length < 100) break
  }
  const digest = hash.digest('hex')
  fingerprints.set(key, digest)
  return digest
}

export const currentFingerprint = async (repo: string, number: number) => {
  if (!REPO.test(repo)) throw new HttpError(400, 'Invalid repo')
  const pr = await githubRest<{ head: { sha: string } }>(`/repos/${repo}/pulls/${number}`)
  return { sha: pr.head.sha, fingerprint: await fingerprintOf(repo, number, pr.head.sha) }
}

const behind = new Map<string, boolean>()

const carries = new Map<string, boolean>()

const carriesMergedParent = async (repo: string, parent: { headSha: string; baseRef: string }, childSha: string): Promise<boolean> => {
  const key = `${repo}:${parent.headSha}:${childSha}`
  const known = carries.get(key)
  if (known !== undefined) return known
  try {
    return remember(carries, key, await carriesParent((range) => githubRest<Compared>(`/repos/${repo}/compare/${range}`), parent, childSha))
  } catch {
    return false
  }
}

const remember = (cache: Map<string, boolean>, key: string, value: boolean) => {
  cache.set(key, value)
  return value
}

const isBehind = async (repo: string, parentSha: string, childSha: string): Promise<boolean> => {
  const key = `${repo}:${parentSha}...${childSha}`
  const known = behind.get(key)
  if (known !== undefined) return known
  try {
    const compared = await githubRest<{ behind_by: number }>(`/repos/${repo}/compare/${parentSha}...${childSha}`)
    behind.set(key, compared.behind_by > 0)
    return compared.behind_by > 0
  } catch {
    return false
  }
}

const loadProject = async (ticket: string, linearKey: string | undefined, defaultRepo: string): Promise<{ project: HubProject; viewer: string }> => {
  let sources: TicketSource[] = [{ id: ticket, title: '', state: '', stateType: '', url: '', links: [] }]
  let title = ticket
  let url = ''
  let error: string | null = null
  if (linearKey) {
    try {
      const { issue } = await linearRequest<{ issue: LinearIssue | null }>(linearKey, ISSUE_QUERY, { id: ticket })
      if (!issue) throw new Error(`Linear has no ticket ${ticket}`)
      sources = ticketsFromLinear(issue)
      title = issue.title
      url = issue.url
    } catch (failure) {
      error = `Linear: ${failure instanceof Error ? failure.message : String(failure)}. Showing PRs matched by title only.`
    }
  }
  const attached = await attachedTo(ticket).catch(() => [])
  if (attached.length > 0) sources = sources.map((source, position) => (position === 0 ? { ...source, links: [...source.links, ...attached] } : source))
  const { viewer, prs: found } = await fetchPrs(defaultRepo, sources, ticket)
  const nodes = found.filter((node) => shownTestPr(node.repository.nameWithOwner, node.headRefName))
  const mine = nodes.filter((node) => node.author?.login === viewer)
  const ticketsOf = (node: GithubPrNode) =>
    sources
      .filter(
        (source) =>
          mentionsTicket(node.title, source.id) ||
          source.links.some((link) => link.repo === node.repository.nameWithOwner && link.number === node.number),
      )
      .map((source) => source.id)
  const base = await Promise.all(
    mine.map(async (node) => {
      const repo = node.repository.nameWithOwner
      const run = currentRun(`${repo}#${node.number}`.toLowerCase())
      const local = { ...(await readLocal(repo, node.number)), ordering: run?.status === 'running' && run.kind === 'order' }
      const state = node.state === 'MERGED' ? ('merged' as const) : node.state === 'CLOSED' ? ('closed' as const) : ('open' as const)
      const needsFingerprint = state === 'open' && local.approval !== null && local.approval.sha !== node.headRefOid
      const fingerprint = needsFingerprint ? await fingerprintOf(repo, node.number, node.headRefOid).catch(() => null) : null
      return {
        repo,
        number: node.number,
        title: node.title,
        url: node.url,
        author: node.author?.login ?? '',
        state,
        draft: node.isDraft,
        baseRef: node.baseRefName,
        headRef: node.headRefName,
        movedOffRef: movedOffRefOf(node),
        headSha: node.headRefOid,
        additions: node.additions,
        deletions: node.deletions,
        mergedAt: node.mergedAt,
        tickets: ticketsOf(node),
        bug: sources.some((source) => source.bug === true && ticketsOf(node).includes(source.id)),
        hasSession: local.hasSession,
        prepared: local.preparedByApp === true && local.hasOrder === true,
        own: ownStatus({ state, headSha: node.headRefOid }, local, fingerprint),
      }
    }),
  )
  const linked = withParentsAndStatus(base, (pr) => pr.own)
  const openSha = new Map(linked.filter((pr) => pr.state === 'open').map((pr) => [pr.number, pr.headSha]))
  const prs: HubPr[] = await Promise.all(
    linked.map(async ({ own: _own, movedOffRef: _movedOffRef, ...pr }) => {
      const baseSha = pr.basePr === null ? undefined : openSha.get(pr.basePr)
      const mergedParent = linked.find((other) => other.number === pr.parent && other.state === 'merged')
      const onMergedParent = pr.state === 'open' && mergedParent !== undefined && (pr.basePr === null || pr.basePr === mergedParent.number) ? await carriesMergedParent(pr.repo, mergedParent, pr.headSha) : false
      return { ...pr, behindParent: pr.state === 'open' && baseSha !== undefined ? await isBehind(pr.repo, baseSha, pr.headSha) : false, ...(onMergedParent ? { onMergedParent } : {}) }
    }),
  )
  prs.sort((a, b) => a.number - b.number)
  const tickets: HubTicket[] = sources.map(({ links: _links, ...source }) => ({
    ...source,
    prs: prs.filter((pr) => pr.tickets.includes(source.id)).map((pr) => pr.number),
  }))
  const teamPrs: TeamPr[] = nodes
    .filter((node) => node.author?.login !== viewer && ticketsOf(node).length > 0)
    .map((node) => ({
      repo: node.repository.nameWithOwner,
      number: node.number,
      title: node.title,
      url: node.url,
      author: node.author?.login ?? '',
      state: node.state === 'MERGED' ? ('merged' as const) : node.state === 'CLOSED' ? ('closed' as const) : ('open' as const),
      tickets: ticketsOf(node),
    }))
    .sort((a, b) => a.number - b.number)
  return { project: { ticket, title, url, tickets, prs, teamPrs, error }, viewer }
}

// Pages and timers ask at the same moment; they share one reading. "Sync now" always starts its own.
/** What was read last, without asking anybody. */
export const hubNow = (): Hub | null => cached?.hub ?? null

export const loadHub = async (fresh: boolean): Promise<Hub> => {
  if (!fresh && cached && Date.now() - cached.at < HUB_TTL_MS) return cached.hub
  if (!fresh && loading) return loading
  const mine = readHub().finally(() => {
    if (loading === mine) loading = null
  })
  loading = mine
  return mine
}

interface KeptHub {
  at: number
  hub: Hub
}
const KEPT_FILE = path.join(DATA_DIR, 'hub-kept.json')
// Pages may show what was read this long ago while a new reading runs. Older than that they wait.
const SHOWN_FOR_MS = 10 * 60_000
const KEEP_EVERY_MS = 4 * 60_000
let keptAt = 0

// Only once after a start: the last reading before it, when the list of projects is still the same.
const keptHub = (): Promise<KeptHub | null> =>
  (keptFrom ??= Promise.all([readJson(KEPT_FILE).catch(() => null), readProjects()]).then(([raw, { projects }]) => {
    const kept = raw as KeptHub | null
    const found = new Map((kept?.hub?.projects ?? []).map((project) => [project.ticket, project]))
    if (!kept || projects.length !== found.size || !projects.every(({ ticket }) => found.has(ticket))) return null
    return { at: kept.at, hub: { ...kept.hub, projects: projects.flatMap(({ ticket }) => found.get(ticket) ?? []) } }
  }))

const keep = async (hub: Hub): Promise<void> => {
  if (Date.now() - keptAt < KEEP_EVERY_MS || hub.projects.some((project) => project.error)) return
  keptAt = Date.now()
  await writeJson(KEPT_FILE, { at: keptAt, hub } satisfies KeptHub)
}

// For pages only: what was read last, at once, and a new reading behind it that tells the page. Whatever decides or writes asks `loadHub`, which waits.
export const shownHub = async (): Promise<Hub> => {
  const known = cached ?? (await keptHub().catch(() => null))
  if (!known || Date.now() - known.at > SHOWN_FOR_MS) return loadHub(false)
  if (!cached || Date.now() - cached.at >= HUB_TTL_MS) void loadHub(false).catch((error: unknown) => console.error('[pr-review] the projects could not be read', error))
  return known.hub
}

const readHub = async (defaultRepo = process.env.PR_REVIEW_DEFAULT_REPO ?? 'anchor-g/mono'): Promise<Hub> => {
  const turn = ++begun
  const [config, stored] = await Promise.all([readConfig(), readProjects()])
  const loaded = await Promise.all(
    stored.projects.map((entry) =>
      loadProject(entry.ticket, config.linearApiKey, defaultRepo).catch((failure: unknown) => ({
        viewer: '',
        project: {
          ticket: entry.ticket,
          title: entry.ticket,
          url: '',
          tickets: [],
          prs: [],
          teamPrs: [],
          error: failure instanceof Error ? failure.message : String(failure),
        } satisfies HubProject,
      })),
    ),
  )
  const reopened = new Set((await openReopened().catch(() => [])).map((entry) => entry.ticket))
  const hub: Hub = {
    projects: loaded.map((entry) => (reopened.has(entry.project.ticket) ? { ...entry.project, reopened: true } : entry.project)),
    linear: Boolean(config.linearApiKey),
    viewer: loaded.find((entry) => entry.viewer)?.viewer ?? '',
    syncedAt: new Date().toISOString(),
  }
  if (turn < keepFrom) return cached?.hub ?? hub
  keepFrom = turn
  cached = { at: Date.now(), hub }
  bump('hub')
  void keep(hub).catch((error: unknown) => console.error('[pr-review] the projects could not be kept for the next start', error))
  return hub
}

export interface OpenTicket {
  id: string
  title: string
  url: string
  state: string
  updatedAt: string
  parent: { id: string; title: string; url: string } | null
}

const OPEN_TICKETS_QUERY = `query {
  viewer {
    assignedIssues(first: 40, orderBy: updatedAt, filter: { state: { type: { in: ["triage", "backlog", "unstarted"] } } }) {
      nodes { identifier title url updatedAt state { name } parent { identifier title url } }
    }
  }
}`

export const myOpenTickets = async (): Promise<OpenTicket[] | null> => {
  const key = (await readConfig()).linearApiKey
  if (!key) return null
  const data = await linearRequest<{ viewer: { assignedIssues: { nodes: { identifier: string; title: string; url: string; updatedAt: string; state: { name: string }; parent: { identifier: string; title: string; url: string } | null }[] } } }>(key, OPEN_TICKETS_QUERY, {})
  return data.viewer.assignedIssues.nodes.map((node) => ({ id: node.identifier, title: node.title, url: node.url, state: node.state.name, updatedAt: node.updatedAt, parent: node.parent ? { id: node.parent.identifier, title: node.parent.title, url: node.parent.url } : null }))
}

readMergesWith(async () => mergedTickets((await shownHub()).projects))
