export const PR_STATUSES = ['merged', 'closed', 'queued', 'approved', 'changed', 'asks', 'claude', 'ordering', 'review', 'ready', 'waiting'] as const
export type PrStatus = (typeof PR_STATUSES)[number]

export const STATUS_LABEL: Record<PrStatus, string> = {
  merged: 'Merged',
  closed: 'Closed',
  queued: 'In the merge queue',
  approved: 'Approved by you',
  changed: 'Changed since approval',
  asks: 'Claude waits for your answer',
  claude: 'With Claude',
  ordering: 'Claude is ordering',
  review: 'In review',
  ready: 'Ready to start',
  waiting: 'Waiting on parent',
}

export const STATUS_SHORT: Record<PrStatus, string> = {
  merged: 'Merged',
  closed: 'Closed',
  queued: 'Merge queue',
  approved: 'Approved',
  changed: 'Changed',
  asks: 'Needs answer',
  claude: 'With Claude',
  ordering: 'Ordering',
  review: 'In review',
  ready: 'Ready',
  waiting: 'Waiting',
}

export const STATUS_ACTION: Partial<Record<PrStatus, string>> = {
  changed: 'Review changes',
  asks: 'Answer Claude',
  claude: 'Read replies',
  review: 'Continue',
  ready: 'Start',
}

export const BAR_ORDER: PrStatus[] = ['merged', 'queued', 'approved', 'changed', 'asks', 'review', 'ordering', 'claude', 'ready', 'waiting', 'closed']

export interface HubPr {
  repo: string
  number: number
  title: string
  url: string
  author: string
  state: 'open' | 'closed' | 'merged'
  draft: boolean
  baseRef: string
  headRef: string
  headSha: string
  additions: number
  deletions: number
  mergedAt: string | null
  tickets: string[]
  parent: number | null
  basePr?: number | null
  status: PrStatus
  detail: string
  behindParent: boolean
  onMergedParent?: boolean
  hasSession: boolean
  // The app ordered its first review and you did nothing in it yet.
  prepared?: boolean
  bug?: boolean
}

export interface HubTicket {
  id: string
  title: string
  state: string
  stateType: string
  url: string
  prs: number[]
  labels?: string[]
  bug?: boolean
  assignee?: string | null
  creator?: string | null
  creatorId?: string | null
  createdAt?: string | null
  parent?: string | null
}

export interface TeamPr {
  repo: string
  number: number
  title: string
  url: string
  author: string
  state: 'open' | 'closed' | 'merged'
  tickets: string[]
}

export interface HubProject {
  ticket: string
  title: string
  url: string
  tickets: HubTicket[]
  prs: HubPr[]
  teamPrs: TeamPr[]
  error: string | null
  // Its ticket is done, but a later bug brought it back.
  reopened?: boolean
}

export interface Hub {
  projects: HubProject[]
  linear: boolean
  viewer: string
  syncedAt: string
}

export interface Approval {
  sha: string
  fingerprint: string
  at: string
}

export interface LocalReview {
  approval: Approval | null
  cycles: { number: number; sentAt: string | null; finishedAt: string | null; comments: number }[]
  viewedLines: number
  hasSession: boolean
  asks?: number
  ordering?: boolean
  // The app opened its only cycle, so an open cycle does not mean that you began.
  preparedByApp?: boolean
}

export const NO_LOCAL: LocalReview = { approval: null, cycles: [], viewedLines: 0, hasSession: false }

type OwnStatus = Exclude<PrStatus, 'ready' | 'waiting'> | 'untouched'

export const ownStatus = (
  pr: Pick<HubPr, 'state' | 'headSha'>,
  local: LocalReview,
  currentFingerprint: string | null,
): { status: OwnStatus; detail: string } => {
  if (pr.state === 'merged') return { status: 'merged', detail: '' }
  if (pr.state === 'closed') return { status: 'closed', detail: 'closed without merging' }
  const last = local.cycles[local.cycles.length - 1]
  if (local.approval) {
    const same = local.approval.sha === pr.headSha || (currentFingerprint !== null && currentFingerprint === local.approval.fingerprint)
    return same
      ? { status: 'approved', detail: `approved at ${local.approval.sha.slice(0, 7)}` }
      : { status: 'changed', detail: `its diff changed after ${local.approval.sha.slice(0, 7)}, the commit you approved` }
  }
  if (last?.sentAt && !last.finishedAt) return { status: 'claude', detail: `cycle ${last.number} sent · Claude is working` }
  if (local.ordering) return { status: 'ordering', detail: `Claude is ordering the changes${last ? ` of cycle ${last.number}` : ''} · not ready to review yet` }
  const asks = local.asks ?? 0
  if (asks > 0) return { status: 'asks', detail: `Claude asked ${asks} question${asks === 1 ? '' : 's'} and changed nothing for ${asks === 1 ? 'it' : 'them'} yet` }
  if (last?.sentAt && last.finishedAt) return { status: 'claude', detail: `cycle ${last.number} answered · replies to read` }
  if (local.preparedByApp && local.cycles.length === 1 && local.viewedLines === 0 && last?.comments === 0) return { status: 'untouched', detail: '' }
  if (last || local.viewedLines > 0) {
    const pending = last?.comments ?? 0
    const parts = [
      last ? `cycle ${last.number}` : null,
      local.viewedLines > 0 ? 'some lines viewed' : null,
      pending > 0 ? `${pending} comment${pending === 1 ? '' : 's'} not sent` : null,
    ].filter((part) => part !== null)
    return { status: 'review', detail: parts.join(' · ') }
  }
  return { status: 'untouched', detail: '' }
}

const UNLOCKS: ReadonlySet<string> = new Set(['merged', 'approved'])

export const withParentsAndStatus = <T extends Pick<HubPr, 'number' | 'baseRef' | 'headRef' | 'state'> & { movedOffRef?: string | null }>(
  prs: T[],
  own: (pr: T) => { status: OwnStatus; detail: string },
): (T & { parent: number | null; basePr: number | null; status: PrStatus; detail: string })[] => {
  const byHead = new Map(prs.filter((pr) => pr.state !== 'closed').map((pr) => [pr.headRef, pr.number]))
  const mergedByHead = new Map(prs.filter((pr) => pr.state === 'merged').map((pr) => [pr.headRef, pr.number]))
  const base = prs.map((pr) => {
    const owner = byHead.get(pr.baseRef)
    const basePr = owner === undefined || owner === pr.number ? null : owner
    const formerParent = pr.movedOffRef ? mergedByHead.get(pr.movedOffRef) : undefined
    return { pr, parent: formerParent === undefined || formerParent === pr.number ? basePr : formerParent, basePr, ...own(pr) }
  })
  const statusOf = new Map(base.map((entry) => [entry.pr.number, entry.status]))
  return base.map(({ pr, parent, basePr, status, detail }) => {
    if (status !== 'untouched') return { ...pr, parent, basePr, status, detail }
    const unlocked = parent === null || UNLOCKS.has(statusOf.get(parent) ?? '')
    return {
      ...pr,
      parent,
      basePr,
      status: unlocked ? ('ready' as const) : ('waiting' as const),
      detail: parent === null ? `based on ${pr.baseRef}` : unlocked ? `parent #${parent} is done` : `waiting for #${parent}`,
    }
  })
}

export interface TreeRow<T> {
  pr: T
  depth: number
  last: boolean
  guides: boolean[]
}

export const treeRows = <T extends { number: number; parent: number | null }>(prs: T[]): TreeRow<T>[] => {
  const numbers = new Set(prs.map((pr) => pr.number))
  const rows: TreeRow<T>[] = []
  const walk = (parent: number | null, depth: number, guides: boolean[]) => {
    const kids = prs
      .filter((pr) => (pr.parent !== null && numbers.has(pr.parent) ? pr.parent : null) === parent)
      .sort((a, b) => a.number - b.number)
    kids.forEach((pr, position) => {
      const last = position === kids.length - 1
      rows.push({ pr, depth, last, guides })
      walk(pr.number, depth + 1, [...guides, !last])
    })
  }
  walk(null, 0, [])
  return rows
}

export const hiddenStatuses = (selected: readonly PrStatus[]): PrStatus[] =>
  selected.length === 0 ? [] : PR_STATUSES.filter((status) => !selected.includes(status) && !(status === 'ordering' && selected.includes('review')) && !(status === 'queued' && selected.includes('approved')))

export const filterLabel = (selected: readonly PrStatus[]): string =>
  selected.length === 0
    ? 'All statuses'
    : selected.length <= 2
      ? BAR_ORDER.filter((status) => selected.includes(status))
          .map((status) => STATUS_SHORT[status])
          .join(', ')
      : `${selected.length} statuses`

export const keepingPrs = <T extends { number: number; parent: number | null }>(prs: T[], keep: (pr: T) => boolean): T[] => {
  const byNumber = new Map(prs.map((pr) => [pr.number, pr]))
  const keptAncestor = (pr: T): number | null => {
    const seen = new Set<number>([pr.number])
    let parent = pr.parent === null ? undefined : byNumber.get(pr.parent)
    while (parent && !keep(parent) && !seen.has(parent.number)) {
      seen.add(parent.number)
      parent = parent.parent === null ? undefined : byNumber.get(parent.parent)
    }
    return parent && keep(parent) ? parent.number : null
  }
  return prs.filter(keep).map((pr) => ({ ...pr, parent: keptAncestor(pr) }))
}

export const showingStatuses = <T extends { number: number; parent: number | null; status: PrStatus }>(
  prs: T[],
  hidden: readonly PrStatus[],
  alwaysShow: number | null = null,
): T[] => (hidden.length === 0 ? prs : keepingPrs(prs, (pr) => pr.number === alwaysShow || !hidden.includes(pr.status)))

export const railsOf = (depth: number, last: boolean, guides: boolean[], origin = 22, step = 22, gap = 22, color = '#636e7b') => {
  const column = (level: number) => origin + level * step
  const lines: [left: number, top: string, width: string, height: string][] = [
    ...guides.flatMap((on, position) => (on ? [[column(position), '0', '1px', '100%'] as [number, string, string, string]] : [])),
    [column(depth), '0', '1px', last ? '50%' : '100%'],
    [column(depth), '50%', `${Math.max(4, gap - 8)}px`, '1px'],
  ]
  return {
    paddingLeft: column(depth) + gap,
    backgroundImage: lines.map(() => `linear-gradient(${color},${color})`).join(', '),
    backgroundPosition: lines.map(([left, top]) => `${left}px ${top}`).join(', '),
    backgroundSize: lines.map(([, , width, height]) => `${width} ${height}`).join(', '),
    backgroundRepeat: 'no-repeat',
  }
}

const OPEN_FOR_REVIEW: ReadonlySet<PrStatus> = new Set(['review', 'ordering', 'asks', 'claude', 'ready', 'changed'])

export const parallelGroups = <T extends { number: number; parent: number | null; status: PrStatus }>(prs: T[]): T[][] => {
  const groups = new Map<string, T[]>()
  for (const pr of prs) {
    if (!OPEN_FOR_REVIEW.has(pr.status)) continue
    const key = String(pr.parent)
    groups.set(key, [...(groups.get(key) ?? []), pr])
  }
  return [...groups.values()].filter((group) => group.length > 1)
}

export interface RestackStep<T> {
  pr: T
  onto: T
  ontoMerged?: boolean
}

export const restackPlan = <T extends { number: number; parent: number | null; basePr?: number | null; behindParent: boolean; onMergedParent?: boolean; state: string }>(
  prs: T[],
): RestackStep<T>[] => {
  const byNumber = new Map(prs.map((pr) => [pr.number, pr]))
  const stale = new Set<number>()
  const steps: RestackStep<T>[] = []
  for (const { pr } of treeRows(prs)) {
    const onto = byNumber.get(pr.basePr ?? pr.parent ?? Number.NaN)
    const mergedParent = byNumber.get(pr.parent ?? Number.NaN)
    if (pr.state === 'open' && pr.onMergedParent && mergedParent?.state === 'merged' && (!onto || onto === mergedParent)) {
      stale.add(pr.number)
      steps.push({ pr, onto: mergedParent, ontoMerged: true })
      continue
    }
    if (!onto || onto.state !== 'open' || pr.state !== 'open') continue
    if (pr.behindParent || stale.has(onto.number) || stale.has(pr.parent ?? Number.NaN)) {
      stale.add(pr.number)
      steps.push({ pr, onto })
    }
  }
  return steps
}

export const statusCounts = (prs: { status: PrStatus }[]): [PrStatus, number][] =>
  BAR_ORDER.map((status) => [status, prs.filter((pr) => pr.status === status).length] as [PrStatus, number]).filter(
    ([, count]) => count > 0,
  )

export const summaryOf = (prs: { status: PrStatus }[]): string =>
  [`${prs.length} PR${prs.length === 1 ? '' : 's'}`, ...statusCounts(prs).map(([status, count]) => `${count} ${STATUS_SHORT[status].toLowerCase()}`)].join(' · ')

const NEXT_ORDER: PrStatus[] = ['asks', 'claude', 'changed', 'review', 'ready']

export const nextUp = <T extends { number: number; status: PrStatus }>(prs: T[]): T | null => {
  for (const status of NEXT_ORDER) {
    const found = prs.find((pr) => pr.status === status)
    if (found) return found
  }
  return null
}

export const shapeOf = (prs: { number: number; parent: number | null; status: PrStatus }[]): string => {
  if (prs.length === 0) return 'no PRs yet'
  const hasBranch = prs.some((pr) => prs.filter((other) => other.parent === pr.number).length > 1)
  const roots = prs.filter((pr) => pr.parent === null).length
  const shape = hasBranch ? 'tree' : roots > 1 ? `${roots} separate lines` : prs.length === 1 ? 'single PR' : `one line of ${prs.length}`
  const parallel = parallelGroups(prs).reduce((sum, group) => sum + group.length, 0)
  return parallel > 0 ? `${shape}, ${parallel} reviewable in parallel` : shape
}

export const TICKET_ID = /^[A-Za-z][A-Za-z0-9]{1,9}-\d{1,7}$/

const BUG_LABEL = /(^|[^a-z])bug([^a-z]|$)/i

export const isBugLabel = (label: string): boolean => BUG_LABEL.test(label)

export const mentionsTicket = (title: string, ticket: string): boolean =>
  new RegExp(`(^|[^A-Za-z0-9])${ticket}([^0-9]|$)`, 'i').test(title)

const PR_URL = /^https?:\/\/github\.com\/([^/]+)\/([^/]+)\/pull\/(\d+)/

export const prFromUrl = (url: string): { repo: string; number: number } | null => {
  const match = PR_URL.exec(url)
  return match ? { repo: `${match[1]}/${match[2]}`, number: Number(match[3]) } : null
}

export const prLink = (pr: { repo: string; number: number }) => `?pr=${encodeURIComponent(`${pr.repo}#${pr.number}`)}&view=review`
const leadWork = new Map<string, string>()

export const setLeadLinks = (leads: Record<string, string>) => {
  leadWork.clear()
  for (const [ticket, id] of Object.entries(leads)) leadWork.set(ticket.toUpperCase(), id)
}

export const projectLink = (ticket: string) => {
  const lead = leadWork.get(ticket.toUpperCase())
  return lead ? `?work=${encodeURIComponent(lead)}` : `?project=${encodeURIComponent(ticket)}`
}

export interface BugComment {
  id: string
  author: string
  at: string
  body: string
  replyTo: string | null
}

export interface BugDetail {
  id: string
  title: string
  url: string
  state: string
  description: string
  creator: string | null
  assignee: string | null
  createdAt: string
  comments: BugComment[]
}

interface BugSource {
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

const LINEAR_FILE = /https:\/\/uploads\.linear\.app(\/[0-9a-f-]{36}\/[0-9a-f-]{36}\/[0-9a-f-]{36})(\?[^\s)"'<>]*)?/g
export const LINEAR_FILE_PATH = /^\/[0-9a-f-]{36}\/[0-9a-f-]{36}\/[0-9a-f-]{36}$/

export const throughTheApp = (markdown: string): string => markdown.replace(LINEAR_FILE, (_whole, filePath: string) => `/api/automation/bug-file?path=${encodeURIComponent(filePath)}`)

export const bugDetailOf = (issue: BugSource): BugDetail => {
  const oldestFirst = [...issue.comments.nodes].sort((left, right) => left.createdAt.localeCompare(right.createdAt))
  const threads = oldestFirst.filter((comment) => comment.parent === null)
  const ordered = threads.flatMap((thread) => [thread, ...oldestFirst.filter((comment) => comment.parent?.id === thread.id)])
  const orphans = oldestFirst.filter((comment) => !ordered.includes(comment))
  return {
    id: issue.identifier,
    title: issue.title,
    url: issue.url,
    state: issue.state.name,
    description: throughTheApp(issue.description ?? ''),
    creator: issue.creator?.name ?? null,
    assignee: issue.assignee?.name ?? null,
    createdAt: issue.createdAt,
    comments: [...ordered, ...orphans].map((comment) => ({ id: comment.id, author: comment.user?.name ?? 'someone', at: comment.createdAt, body: throughTheApp(comment.body), replyTo: comment.parent?.id ?? null })),
  }
}

const TICKET_IN_TEXT = /\b[A-Z][A-Z0-9]{1,9}-\d{1,7}\b/g

export const ticketsOfPr = (title: string, linked: string[], project: string | null): string[] => [...new Set([...(title.match(TICKET_IN_TEXT) ?? []), ...linked])].filter((id) => id !== project).slice(0, 3)

export const withMergeQueue = <P extends { prs: { repo: string; number: number; state: string; status: PrStatus }[] }>(
  projects: readonly P[],
  entries: readonly { owner: string; repo: string; number: number; state: string }[],
): P[] => {
  const queued = new Set(entries.filter((entry) => entry.state === 'queued').map((entry) => `${entry.owner}/${entry.repo}#${entry.number}`.toLowerCase()))
  if (queued.size === 0) return [...projects]
  return projects.map((project) => ({
    ...project,
    prs: project.prs.map((pr) => (pr.state === 'open' && queued.has(`${pr.repo}#${pr.number}`.toLowerCase()) ? { ...pr, status: 'queued' as const } : pr)),
  }))
}

export const withRunningClaude = <P extends { prs: { repo: string; number: number; state: string; status: PrStatus }[] }>(
  projects: readonly P[],
  runs: readonly { key: string; kind: string }[],
): P[] => {
  const working = new Set(runs.filter((run) => run.kind !== 'order' && /^[^:\s]+\/[^#\s]+#\d+$/.test(run.key)).map((run) => run.key.toLowerCase()))
  if (working.size === 0) return [...projects]
  return projects.map((project) => ({
    ...project,
    prs: project.prs.map((pr) => (pr.state === 'open' && working.has(`${pr.repo}#${pr.number}`.toLowerCase()) ? { ...pr, status: 'claude' as const } : pr)),
  }))
}
