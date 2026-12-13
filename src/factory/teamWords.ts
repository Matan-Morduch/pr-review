import type { TeamReviewFact, TeamWordFact } from './inboxTypes'

interface Author {
  login: string
  __typename?: string
}

export interface SearchedPr {
  number: number
  title: string
  url: string
  isDraft: boolean
  createdAt: string
  updatedAt: string
  baseRefName: string
  headRefName: string
  headRefOid: string
  additions: number
  deletions: number
  author: Author | null
  repository: { nameWithOwner: string }
  reviews?: { nodes: ({ state: string; body: string; submittedAt: string | null; author: Author | null } | null)[] }
  comments?: { nodes: ({ body: string; createdAt: string; author: Author | null } | null)[] }
}

export const PR_FIELDS = 'number title url isDraft createdAt updatedAt baseRefName headRefName headRefOid additions deletions author { login __typename } repository { nameWithOwner }'
export const teamQuery = `query {
  viewer { login }
  mine: search(query: "is:pr is:open author:@me archived:false sort:updated-desc", type: ISSUE, first: 100) { nodes { ... on PullRequest { ${PR_FIELDS} reviews(last: 20) { nodes { state body submittedAt author { login __typename } } } comments(last: 10) { nodes { body createdAt author { login __typename } } } } } }
  asked: search(query: "is:pr is:open review-requested:@me archived:false sort:created-desc", type: ISSUE, first: 50) { nodes { ... on PullRequest { ${PR_FIELDS} } } }
}`

const COMMENTS_FOR_MS = 14 * 24 * 60 * 60 * 1000

const isPerson = (author: Author | null | undefined, viewer: string): author is Author => Boolean(author) && author?.__typename !== 'Bot' && !/\[bot\]$/i.test(author?.login ?? '') && author?.login !== viewer

const oneLine = (text: string) => text.replace(/\s+/g, ' ').trim().slice(0, 300)

const latest = <T extends { at: string }>(words: T[]): T | undefined => [...words].sort((left, right) => left.at.localeCompare(right.at)).at(-1)

// What a teammate's last real verdict is: a plain comment after "changes requested" does not take the request back.
export const teamWords = (prs: readonly SearchedPr[], viewer: string, now: number): { changesRequested: TeamWordFact[]; comments: TeamWordFact[] } => {
  const changesRequested: TeamWordFact[] = []
  const comments: TeamWordFact[] = []
  for (const pr of prs) {
    const place = { repo: pr.repository.nameWithOwner, number: pr.number }
    const reviews = (pr.reviews?.nodes ?? []).flatMap((review) => (review?.submittedAt ? [{ ...review, at: review.submittedAt }] : []))
    const verdicts = new Map<string, (typeof reviews)[number]>()
    for (const review of reviews.filter((entry) => isPerson(entry.author, viewer) && entry.state !== 'COMMENTED' && entry.state !== 'PENDING').sort((left, right) => left.at.localeCompare(right.at))) verdicts.set(review.author?.login ?? '', review)
    for (const [by, review] of verdicts) if (review.state === 'CHANGES_REQUESTED') changesRequested.push({ ...place, by, text: oneLine(review.body), at: review.at })
    const said = [
      ...(pr.comments?.nodes ?? []).flatMap((comment) => (comment ? [{ by: comment.author, text: oneLine(comment.body), at: comment.createdAt }] : [])),
      ...reviews.filter((review) => review.state === 'COMMENTED' && review.body.trim()).map((review) => ({ by: review.author, text: oneLine(review.body), at: review.at })),
    ]
    const last = latest(said)
    if (last && isPerson(last.by, viewer) && now - Date.parse(last.at) < COMMENTS_FOR_MS) comments.push({ ...place, by: last.by.login, text: last.text, at: last.at })
  }
  return { changesRequested, comments }
}

export const reviewRequests = (prs: readonly SearchedPr[]): TeamReviewFact[] =>
  prs.map((pr) => ({ repo: pr.repository.nameWithOwner, number: pr.number, title: pr.title, author: pr.author?.login ?? 'someone', at: pr.createdAt, lines: pr.additions + pr.deletions }))
