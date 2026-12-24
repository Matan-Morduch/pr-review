import { execute, type Node, parseQuery } from './graphql.ts'
import { STATES, type World, type WorldPr, type WorldStore, type WorldTicket } from './world.ts'

const EPOCH = '2026-12-01T08:00:00.000Z'
const countLines = (patch: string, sign: string) => patch.split('\n').filter((line) => line.startsWith(sign)).length
const added = (pr: WorldPr) => pr.additions ?? (pr.files ?? []).reduce((sum, file) => sum + countLines(file.patch, '+'), 0)
const removed = (pr: WorldPr) => pr.deletions ?? (pr.files ?? []).reduce((sum, file) => sum + countLines(file.patch, '-'), 0)
const urlOf = (pr: WorldPr) => `https://github.com/${pr.repo}/pull/${pr.number}`
const ticketUrl = (id: string) => `https://linear.app/sandbox/issue/${id}`
const stateOf = (name: string) => STATES.find((state) => state.name === name) ?? { id: `st-${name}`, name, type: 'started' }
const limited = <T>(list: T[], first: unknown) => ({ issueCount: list.length, nodes: list.slice(0, typeof first === 'number' ? first : 100) })

const prNode = (world: World, pr: WorldPr): Node => ({
  id: `PR_${pr.repo}#${pr.number}`,
  number: pr.number,
  title: pr.title,
  url: urlOf(pr),
  state: pr.state,
  isDraft: pr.draft ?? false,
  mergedAt: pr.mergedAt ?? null,
  updatedAt: pr.updatedAt ?? EPOCH,
  createdAt: pr.createdAt ?? EPOCH,
  baseRefName: pr.base,
  headRefName: pr.head,
  headRefOid: pr.sha,
  additions: added(pr),
  deletions: removed(pr),
  author: { login: pr.author ?? world.viewer },
  repository: { nameWithOwner: pr.repo },
  mergeable: pr.mergeable ?? 'MERGEABLE',
  mergeStateStatus: pr.mergeState ?? 'CLEAN',
  reviewDecision: pr.reviewDecision ?? null,
  commits: { nodes: [{ commit: { oid: pr.sha, statusCheckRollup: pr.checks === null ? null : { state: pr.checks ?? 'SUCCESS' } } }] },
  timelineItems: { nodes: pr.movedOffRef ? [{ oldBase: pr.movedOffRef, newBase: pr.base }] : [] },
  reviews: { nodes: (pr.reviews ?? []).map((review) => ({ ...review, author: { login: review.author }, submittedAt: review.at })) },
  reviewRequests: { nodes: (pr.reviewers ?? []).map((login) => ({ requestedReviewer: { login } })) },
  comments: { nodes: (pr.comments ?? []).map((comment) => ({ ...comment, author: { login: comment.author }, createdAt: comment.at, url: `${urlOf(pr)}#issuecomment-${comment.id}` })) },
})

export const searchPrs = (world: World, query: string): WorldPr[] => {
  const words = query.split(/\s+/).filter(Boolean)
  const has = (word: string) => words.includes(word)
  const after = (prefix: string) => words.find((word) => word.startsWith(prefix))?.slice(prefix.length)
  const repo = after('repo:')
  const author = after('author:')?.replace('@me', world.viewer)
  const reviewer = (after('review-requested:') ?? after('user-review-requested:'))?.replace('@me', world.viewer)
  const since = after('updated:>=')
  const title = has('in:title') ? words.filter((word) => !word.includes(':')).join(' ').toLowerCase() : ''
  const found = world.prs.filter(
    (pr) =>
      (!repo || pr.repo === repo) &&
      (!author || (pr.author ?? world.viewer) === author) &&
      (!reviewer || (pr.reviewers ?? []).includes(reviewer)) &&
      (!has('is:open') || pr.state === 'OPEN') &&
      (!since || Date.parse(pr.updatedAt ?? EPOCH) >= Date.parse(since)) &&
      pr.title.toLowerCase().includes(title),
  )
  return has('sort:updated-desc') ? found.sort((left, right) => (right.updatedAt ?? EPOCH).localeCompare(left.updatedAt ?? EPOCH)) : found
}

const issueNode = (world: World, ticket: WorldTicket): Node => ({
  id: `issue-${ticket.id}`,
  identifier: ticket.id,
  title: ticket.title,
  url: ticketUrl(ticket.id),
  description: ticket.description ?? null,
  createdAt: ticket.createdAt ?? EPOCH,
  updatedAt: ticket.updatedAt ?? EPOCH,
  state: stateOf(ticket.state),
  completedAt: ticket.completedAt ?? null,
  labels: { nodes: (ticket.labels ?? []).map((name) => ({ name })) },
  assignee: ticket.assignee ? { id: `user-${ticket.assignee}`, name: ticket.assignee } : null,
  creator: { id: `user-${ticket.creator ?? world.viewerName}`, name: ticket.creator ?? world.viewerName },
  team: { states: { nodes: STATES } },
  attachments: { nodes: (ticket.prs ?? []).map((key) => ({ url: `https://github.com/${key.replace('#', '/pull/')}` })) },
  parent: () => {
    const parent = world.tickets.find((candidate) => candidate.id === ticket.parent)
    return parent ? issueNode(world, parent) : null
  },
  relations: () => ({ nodes: (ticket.related ?? []).flatMap((id) => world.tickets.filter((candidate) => candidate.id === id).map((other) => ({ type: 'related', relatedIssue: { identifier: other.id, title: other.title } }))) }),
  inverseRelations: () => ({ nodes: world.tickets.filter((other) => other.related?.includes(ticket.id)).map((other) => ({ type: 'related', issue: { identifier: other.id, title: other.title } })) }),
  children: ({ first }) => limited(world.tickets.filter((candidate) => candidate.parent === ticket.id).map((child) => issueNode(world, child)), first),
  comments: {
    nodes: (ticket.comments ?? []).map((comment) => ({
      id: comment.id,
      body: comment.body,
      createdAt: comment.at,
      user: { id: `user-${comment.author}`, name: comment.author },
      parent: comment.parent ? { id: comment.parent } : null,
    })),
  },
})

const findIssue = (world: World, id: unknown) => world.tickets.find((ticket) => ticket.id === id || `issue-${ticket.id}` === id)

export const linearAnswer = (store: WorldStore, body: { query: string; variables?: Record<string, unknown> }): unknown => {
  const parsed = parseQuery(body.query, body.variables)
  const world = store.read()
  const people = [world.viewerName, ...world.people]
  const changeIssue = (id: unknown, apply: (ticket: WorldTicket) => void) => {
    let found = false
    store.change((next) => {
      const ticket = findIssue(next, id)
      if (!ticket) return
      found = true
      apply(ticket)
      ticket.updatedAt = new Date().toISOString()
    })
    return found
  }
  const root: Node = {
    viewer: () => ({
      id: `user-${world.viewerName}`,
      name: world.viewerName,
      assignedIssues: ({ first, filter }: Record<string, unknown>) => {
        const types = (filter as { state?: { type?: { in?: string[] } } } | undefined)?.state?.type?.in
        const mine = world.tickets.filter((ticket) => ticket.assignee === world.viewerName && (!types || types.includes(stateOf(ticket.state).type)))
        return limited(mine.map((ticket) => issueNode(world, ticket)), first)
      },
    }),
    users: () => ({ nodes: people.map((name) => ({ id: `user-${name}`, name, active: true })) }),
    issue: ({ id }) => {
      const found = findIssue(world, id)
      return found ? issueNode(world, found) : null
    },
    // The only list this app asks for: the bugs made since a moment.
    issues: ({ first, filter }) => {
      const since = (filter as { createdAt?: { gt?: string } } | undefined)?.createdAt?.gt ?? EPOCH
      return limited(world.tickets.filter((ticket) => (ticket.createdAt ?? EPOCH) > since && (ticket.labels ?? []).some((label) => /bug/i.test(label))).map((ticket) => issueNode(world, ticket)), first)
    },
    issueUpdate: ({ id, input }) => {
      const change = input as { stateId?: string; assigneeId?: string }
      store.log({ to: 'linear', action: 'issueUpdate', id, input })
      if (change.stateId && world.failMoves?.includes(String(id).replace(/^issue-/, ''))) return { success: false }
      const success = changeIssue(id, (ticket) => {
        const state = STATES.find((candidate) => candidate.id === change.stateId)
        if (state) ticket.state = state.name
        if (change.assigneeId) ticket.assignee = change.assigneeId.replace(/^user-/, '')
      })
      return { success }
    },
    commentCreate: ({ input }) => {
      const { issueId, body: text } = input as { issueId: string; body: string }
      store.log({ to: 'linear', action: 'commentCreate', id: issueId, body: text })
      const id = `comment-${Date.now()}`
      const success = changeIssue(issueId, (ticket) => {
        ticket.comments = [...(ticket.comments ?? []), { id, author: world.viewerName, body: text, at: new Date().toISOString() }]
      })
      return { success, comment: success ? { url: `${ticketUrl(issueId.replace(/^issue-/, ''))}#${id}` } : null }
    },
  }
  return { data: execute(parsed.fields, root, parsed.fragments) }
}

const githubGraphql = (store: WorldStore, body: { query: string }): unknown => {
  const parsed = parseQuery(body.query)
  const world = store.read()
  const root: Node = {
    viewer: { login: world.viewer },
    search: ({ query, first, after }) => {
      const found = searchPrs(world, String(query))
      const from = Number(after ?? 0)
      const to = Math.min(from + (typeof first === 'number' ? first : 100), 1000)
      return { issueCount: found.length, pageInfo: { hasNextPage: to < Math.min(found.length, 1000), endCursor: to < found.length ? String(to) : null }, nodes: found.slice(from, to).map((pr) => prNode(world, pr)) }
    },
    repository: ({ owner, name }) => ({
      pullRequest: ({ number }: Record<string, unknown>) => {
        const pr = world.prs.find((candidate) => candidate.repo === `${owner}/${name}` && candidate.number === number)
        return pr ? prNode(world, pr) : null
      },
    }),
    markPullRequestReadyForReview: ({ input }) => {
      const id = (input as { pullRequestId: string }).pullRequestId
      store.log({ to: 'github', action: 'markReady', id })
      store.change((next) => {
        for (const pr of next.prs) if (`PR_${pr.repo}#${pr.number}` === id) pr.draft = false
      })
      return { pullRequest: { isDraft: false } }
    },
  }
  return { data: execute(parsed.fields, root, parsed.fragments) }
}

interface Answer {
  status: number
  body: unknown
}
const ok = (body: unknown): Answer => ({ status: 200, body })
const missing = (): Answer => ({ status: 404, body: { message: 'Not Found' } })
const user = (login: string) => ({ login, avatar_url: '', html_url: `https://github.com/${login}`, type: 'User' })
const html = (text: string) => `<p>${text.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</p>`

const restPr = (world: World, pr: WorldPr) => ({
  number: pr.number,
  title: pr.title,
  body: pr.body ?? '',
  body_html: html(pr.body ?? 'A made-up pull request.'),
  created_at: pr.createdAt ?? EPOCH,
  updated_at: pr.updatedAt ?? EPOCH,
  commits: pr.commits?.length ?? 1,
  labels: [],
  requested_reviewers: (pr.reviewers ?? []).map(user),
  state: pr.state === 'OPEN' ? 'open' : 'closed',
  draft: pr.draft ?? false,
  merged: pr.state === 'MERGED',
  merged_by: pr.state === 'MERGED' ? user(pr.mergedBy ?? world.viewer) : null,
  closed_at: pr.state === 'OPEN' ? null : (pr.mergedAt ?? pr.updatedAt ?? EPOCH),
  merged_at: pr.state === 'MERGED' ? (pr.mergedAt ?? EPOCH) : null,
  merge_commit_sha: pr.mergeSha ?? (pr.state === 'MERGED' ? pr.sha : null),
  html_url: urlOf(pr),
  additions: added(pr),
  deletions: removed(pr),
  changed_files: pr.files?.length ?? 0,
  user: user(pr.author ?? world.viewer),
  base: { ref: pr.base },
  head: { ref: pr.head, sha: pr.sha },
  mergeable: pr.mergeable === 'CONFLICTING' ? false : pr.mergeable === 'UNKNOWN' ? null : true,
  mergeable_state: (pr.mergeState ?? (pr.mergeable === 'CONFLICTING' ? 'dirty' : pr.mergeable === 'UNKNOWN' ? 'unknown' : 'clean')).toLowerCase(),
})

const contentAt = (world: World, repo: string, filePath: string, sha: string): string | null => {
  const at = world.prs.find((pr) => pr.repo === repo && pr.sha === sha)?.files?.find((file) => file.path === filePath)
  return at?.content ?? world.prs.find((pr) => pr.repo === repo && pr.files?.some((file) => file.path === filePath && file.content))?.files?.find((file) => file.path === filePath)?.content ?? null
}

const parentOf = (world: World, pr: WorldPr) => world.prs.find((candidate) => candidate.repo === pr.repo && candidate.head === pr.base)

const SANDBOX_BASE = 'b0'.repeat(20)

const compared = (world: World, repo: string, from: string, to: string) => {
  const child = world.prs.find((pr) => pr.repo === repo && pr.sha === to)
  const parent = child ? parentOf(world, child) : undefined
  const behind = child?.behindParent === true && parent?.sha === from
  // A restacked branch shares only the base with its old parent.
  const shared = child?.restacked ? SANDBOX_BASE : from
  return { ahead_by: to === SANDBOX_BASE ? 0 : 1, behind_by: behind ? 2 : 0, status: behind ? 'diverged' : 'ahead', merge_base_commit: { sha: shared }, commits: [], files: [] }
}

const PULL = /^\/repos\/([^/]+\/[^/]+)\/pulls\/(\d+)(\/[a-z]+)?$/

export const githubAnswer = (store: WorldStore, method: string, url: URL, body: Record<string, unknown>): Answer => {
  const world = store.read()
  if (world.githubDown) return { status: 503, body: { message: 'GitHub is down in this sandbox' } }
  if (url.pathname === '/graphql') return ok(githubGraphql(store, body as { query: string }))
  const firstPage = <T>(list: T[]) => {
    const size = Number(url.searchParams.get('per_page') ?? 30)
    const page = Number(url.searchParams.get('page') ?? 1)
    return ok(list.slice((page - 1) * size, page * size))
  }
  const pull = PULL.exec(url.pathname)
  if (pull) {
    const pr = world.prs.find((candidate) => candidate.repo === pull[1] && candidate.number === Number(pull[2]))
    if (!pr) return missing()
    const change = (apply: (pr: WorldPr) => void) =>
      store.change((next) => {
        const found = next.prs.find((candidate) => candidate.repo === pr.repo && candidate.number === pr.number)
        if (found) apply(found)
      })
    if (method === 'PUT' && pull[3] === '/merge') {
      store.log({ to: 'github', action: 'merge', pr: `${pr.repo}#${pr.number}` })
      if (pr.state !== 'OPEN' || pr.mergeable === 'CONFLICTING') return { status: 405, body: { message: 'Pull Request is not mergeable' } }
      const mergedAt = new Date().toISOString()
      change((found) => Object.assign(found, { state: 'MERGED', mergedAt, updatedAt: mergedAt, mergeSha: `${pr.sha.slice(0, 32)}merged00` }))
      store.change((next) => {
        for (const child of next.prs) if (child.repo === pr.repo && child.state === 'OPEN' && child.base === pr.head) Object.assign(child, { base: pr.base, movedOffRef: pr.head })
      })
      return ok({ merged: true, sha: `${pr.sha.slice(0, 32)}merged00`, message: 'Pull Request successfully merged' })
    }
    if (method === 'PATCH' && !pull[3]) {
      store.log({ to: 'github', action: 'patch', pr: `${pr.repo}#${pr.number}`, body })
      if (body.state === 'closed') change((found) => (found.state = 'CLOSED'))
      return ok(restPr(store.read(), { ...pr, state: body.state === 'closed' ? 'CLOSED' : pr.state }))
    }
    if (method !== 'GET') {
      store.log({ to: 'github', action: `${method} ${url.pathname}`, body })
      return ok({})
    }
    if (!pull[3]) return ok(restPr(world, pr))
    if (pull[3] === '/files') {
      return firstPage((pr.files ?? []).map((file) => ({ filename: file.path, previous_filename: file.previous, status: file.status, additions: countLines(file.patch, '+'), deletions: countLines(file.patch, '-'), patch: file.patch })))
    }
    if (pull[3] === '/commits') {
      return firstPage((pr.commits ?? [{ sha: pr.sha, message: pr.title, at: pr.createdAt ?? EPOCH }]).map((commit) => ({ sha: commit.sha, html_url: `${urlOf(pr)}/commits/${commit.sha}`, author: user(pr.author ?? world.viewer), commit: { message: commit.message, author: { name: pr.author ?? world.viewer, date: commit.at } } })))
    }
    if (pull[3] === '/reviews') {
      return firstPage((pr.reviews ?? []).map((review) => ({ id: review.id, user: user(review.author), state: review.state, body: review.body, body_html: html(review.body), submitted_at: review.at, html_url: `${urlOf(pr)}#review-${review.id}` })))
    }
    if (pull[3] === '/comments') {
      return firstPage((pr.reviewComments ?? []).map((comment) => ({ id: comment.id, user: user(comment.author), body: comment.body, body_html: html(comment.body), path: comment.path, line: comment.line, original_line: comment.line, side: 'RIGHT', diff_hunk: '', created_at: comment.at, in_reply_to_id: comment.replyTo, pull_request_review_id: null, html_url: `${urlOf(pr)}#discussion-${comment.id}` })))
    }
    return missing()
  }
  if (method !== 'GET') {
    store.log({ to: 'github', action: `${method} ${url.pathname}`, body })
    return ok({})
  }
  const previewRuns = /^\/repos\/([^/]+\/[^/]+)\/actions\/workflows\/fe-preview\.yml\/runs$/.exec(url.pathname)
  if (previewRuns) {
    const sha = url.searchParams.get('head_sha')
    const branch = url.searchParams.get('branch')
    const runs = world.prs.filter((pr) => pr.repo === previewRuns[1] && (!branch || pr.head === branch)).flatMap((pr) => pr.previewRuns ?? [{ sha: pr.sha, status: 'completed', conclusion: 'success' }]).filter((run) => !sha || run.sha === sha)
    return ok({ total_count: runs.length, workflow_runs: runs.map((run) => ({ name: 'Frontend Preview', head_sha: run.sha, status: run.status, conclusion: run.conclusion, created_at: run.at ?? EPOCH })) })
  }
  const actions = /^\/repos\/([^/]+\/[^/]+)\/actions\/runs$/.exec(url.pathname)
  if (actions) {
    const now = Date.now()
    const mine = world.prs.filter((pr) => pr.repo === actions[1] && pr.state === 'OPEN' && (pr.author ?? world.viewer) === url.searchParams.get('actor')).slice(0, 8)
    const runs = mine.map((pr) => ({ status: pr.checks === 'PENDING' ? 'queued' : 'completed', run_started_at: new Date(now - 10 * 60_000).toISOString(), updated_at: new Date(now - 4 * 60_000).toISOString() }))
    return ok({ total_count: runs.length, workflow_runs: runs })
  }
  const list = /^\/repos\/([^/]+\/[^/]+)\/pulls$/.exec(url.pathname)
  if (list) {
    const head = url.searchParams.get('head')?.split(':').pop()
    const state = url.searchParams.get('state') ?? 'open'
    return firstPage(world.prs.filter((pr) => pr.repo === list[1] && (state === 'all' || (pr.state === 'OPEN') === (state === 'open')) && (!head || pr.head === head)).map((pr) => restPr(world, pr)))
  }
  const issueComments = /^\/repos\/([^/]+\/[^/]+)\/issues\/(\d+)\/comments$/.exec(url.pathname)
  if (issueComments) {
    const pr = world.prs.find((candidate) => candidate.repo === issueComments[1] && candidate.number === Number(issueComments[2]))
    return firstPage((pr?.comments ?? []).map((comment) => ({ id: comment.id, user: user(comment.author), body: comment.body, body_html: html(comment.body), created_at: comment.at, html_url: `https://github.com/${issueComments[1]}/pull/${issueComments[2]}#issuecomment-${comment.id}` })))
  }
  const compare = /^\/repos\/([^/]+\/[^/]+)\/compare\/(.+)\.\.\.(.+)$/.exec(url.pathname)
  if (compare) return ok(compared(world, compare[1], decodeURIComponent(compare[2]), decodeURIComponent(compare[3])))
  const contents = /^\/repos\/([^/]+\/[^/]+)\/contents\/(.+)$/.exec(url.pathname)
  if (contents) {
    const text = contentAt(world, contents[1], decodeURIComponent(contents[2]), url.searchParams.get('ref') ?? '')
    return text === null ? missing() : ok(text)
  }
  return missing()
}
