export interface Actor {
  login: string
  avatarUrl: string
}

export type RawUser = { login: string; avatar_url: string } | null

export interface RawIssueComment {
  id: number
  user: RawUser
  created_at: string
  body_html?: string
  html_url: string
}

export interface RawReview {
  id: number
  user: RawUser
  state: string
  submitted_at: string | null
  body_html?: string
  html_url: string
}

export interface RawReviewComment {
  id: number
  user: RawUser
  created_at: string
  body_html?: string
  html_url: string
  path: string
  line: number | null
  original_line: number | null
  position: number | null
  diff_hunk: string
  in_reply_to_id?: number
  pull_request_review_id: number | null
}

export interface RawCommit {
  sha: string
  html_url: string
  commit: { message: string; author: { name: string; date: string } | null }
  author: RawUser
}

export interface ThreadComment {
  id: number
  author: Actor
  createdAt: string
  bodyHtml: string
  url: string
}

export interface Thread {
  id: number
  path: string
  line: number | null
  outdated: boolean
  diffHunk: string
  comments: ThreadComment[]
}

export interface CommitEntry {
  sha: string
  url: string
  title: string
  author: Actor
  date: string
}

export type ReviewState = 'APPROVED' | 'CHANGES_REQUESTED' | 'COMMENTED' | 'DISMISSED'

export type TimelineItem =
  | { kind: 'comment'; id: number; author: Actor; createdAt: string; bodyHtml: string; url: string }
  | {
      kind: 'review'
      id: number
      author: Actor
      createdAt: string
      state: ReviewState
      bodyHtml: string
      url: string
      threads: Thread[]
    }
  | { kind: 'commits'; createdAt: string; commits: CommitEntry[] }

export interface RawConversation {
  comments: RawIssueComment[]
  reviews: RawReview[]
  reviewComments: RawReviewComment[]
  commits: RawCommit[]
}

const REVIEW_STATES: readonly string[] = ['APPROVED', 'CHANGES_REQUESTED', 'COMMENTED', 'DISMISSED']

export const toActor = (user: RawUser, fallbackName = 'ghost'): Actor =>
  user ? { login: user.login, avatarUrl: user.avatar_url } : { login: fallbackName, avatarUrl: '' }

const byDate = <T extends { createdAt: string }>(a: T, b: T) => a.createdAt.localeCompare(b.createdAt)

const toThreadComment = (raw: RawReviewComment): ThreadComment => ({
  id: raw.id,
  author: toActor(raw.user),
  createdAt: raw.created_at,
  bodyHtml: raw.body_html ?? '',
  url: raw.html_url,
})

const buildThreads = (reviewComments: RawReviewComment[]) => {
  const sorted = [...reviewComments].sort((a, b) => a.created_at.localeCompare(b.created_at))
  const threads = new Map<number, { root: RawReviewComment; thread: Thread }>()
  for (const raw of sorted) {
    const parent = raw.in_reply_to_id === undefined ? undefined : threads.get(raw.in_reply_to_id)
    if (parent) {
      parent.thread.comments.push(toThreadComment(raw))
      continue
    }
    threads.set(raw.id, {
      root: raw,
      thread: {
        id: raw.id,
        path: raw.path,
        line: raw.line ?? raw.original_line,
        outdated: raw.position === null,
        diffHunk: raw.diff_hunk,
        comments: [toThreadComment(raw)],
      },
    })
  }
  return [...threads.values()]
}

const groupCommits = (items: TimelineItem[]): TimelineItem[] =>
  items.reduce<TimelineItem[]>((grouped, item) => {
    const last = grouped[grouped.length - 1]
    if (item.kind === 'commits' && last?.kind === 'commits') {
      grouped[grouped.length - 1] = { ...last, commits: [...last.commits, ...item.commits] }
      return grouped
    }
    return [...grouped, item]
  }, [])

export const buildTimeline = (raw: RawConversation): TimelineItem[] => {
  const threads = buildThreads(raw.reviewComments)
  const claimed = new Set<number>()

  const reviews = raw.reviews
    .filter((review) => review.submitted_at !== null && REVIEW_STATES.includes(review.state))
    .map((review): TimelineItem => {
      const own = threads.filter(({ root }) => root.pull_request_review_id === review.id)
      own.forEach(({ thread }) => claimed.add(thread.id))
      return {
        kind: 'review',
        id: review.id,
        author: toActor(review.user),
        createdAt: review.submitted_at ?? '',
        state: review.state as ReviewState,
        bodyHtml: review.body_html ?? '',
        url: review.html_url,
        threads: own.map(({ thread }) => thread),
      }
    })
    .filter((item) => item.kind !== 'review' || item.state !== 'COMMENTED' || item.bodyHtml || item.threads.length > 0)

  const orphans = threads
    .filter(({ thread }) => !claimed.has(thread.id))
    .map(
      ({ root, thread }): TimelineItem => ({
        kind: 'review',
        id: root.id,
        author: toActor(root.user),
        createdAt: root.created_at,
        state: 'COMMENTED',
        bodyHtml: '',
        url: root.html_url,
        threads: [thread],
      }),
    )

  const comments = raw.comments.map(
    (comment): TimelineItem => ({
      kind: 'comment',
      id: comment.id,
      author: toActor(comment.user),
      createdAt: comment.created_at,
      bodyHtml: comment.body_html ?? '',
      url: comment.html_url,
    }),
  )

  const commits = raw.commits.map((commit): TimelineItem => {
    const date = commit.commit.author?.date ?? ''
    return {
      kind: 'commits',
      createdAt: date,
      commits: [
        {
          sha: commit.sha,
          url: commit.html_url,
          title: commit.commit.message.split('\n')[0],
          author: toActor(commit.author, commit.commit.author?.name),
          date,
        },
      ],
    }
  })

  return groupCommits([...comments, ...reviews, ...orphans, ...commits].sort(byDate))
}

export const countComments = (items: TimelineItem[]): number =>
  items.reduce((sum, item) => {
    if (item.kind === 'comment') return sum + 1
    if (item.kind === 'review') {
      return sum + (item.bodyHtml ? 1 : 0) + item.threads.reduce((inner, thread) => inner + thread.comments.length, 0)
    }
    return sum
  }, 0)
