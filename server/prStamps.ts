// What a kept answer and GitHub's light answer are compared by: the same facts, read from each side.
export interface PrStampFacts {
  pr: { headSha: string; state: string; baseRef: string; checks?: string | null; reviewDecision?: string | null }
  updatedAt: string
}

export interface ConversationCounts {
  comments: number
  reviews: number
  reviewComments: number
  commits: number
  lastCommit: string | null
}

export interface Light {
  headRefOid: string
  baseRefName: string
  updatedAt: string
  state: string
  isDraft: boolean
  reviewDecision: string | null
  comments: { totalCount: number }
  reviews: { totalCount: number }
  commits: { totalCount: number }
  reviewThreads: { nodes: { comments: { totalCount: number } }[] }
  last: { nodes: { commit: { statusCheckRollup: { state: string } | null } }[] }
}

export const keyOfPr = (pr: { owner: string; repo: string; number: number }) => `${pr.owner}/${pr.repo}#${pr.number}`.toLowerCase()

export const KEY = /^([A-Za-z0-9._-]+)\/([A-Za-z0-9._-]+)#(\d+)$/

export const refOfKey = (key: string): { owner: string; repo: string; number: number } => {
  const found = KEY.exec(key)
  if (!found) throw new Error(`not a pull request key: ${key}`)
  return { owner: found[1], repo: found[2], number: Number(found[3]) }
}

const stateOf = (light: Light) => (light.state === 'MERGED' ? 'merged' : light.state === 'CLOSED' ? 'closed' : light.isDraft ? 'draft' : 'open')

export const prStamp = ({ pr, updatedAt }: PrStampFacts): string => JSON.stringify([pr.headSha, updatedAt, pr.state, pr.baseRef, pr.checks ?? null, pr.reviewDecision ?? null])

export const prStampOfLight = (light: Light): string =>
  prStamp({ pr: { headSha: light.headRefOid, state: stateOf(light), baseRef: light.baseRefName, checks: light.last.nodes[0]?.commit.statusCheckRollup?.state ?? null, reviewDecision: light.reviewDecision }, updatedAt: light.updatedAt })

export const conversationStamp = (counts: ConversationCounts): string => JSON.stringify([counts.comments, counts.reviews, counts.reviewComments, counts.commits, counts.lastCommit])

export const conversationStampOfLight = (light: Light): string =>
  conversationStamp({
    comments: light.comments.totalCount,
    reviews: light.reviews.totalCount,
    reviewComments: light.reviewThreads.nodes.reduce((sum, thread) => sum + thread.comments.totalCount, 0),
    commits: light.commits.totalCount,
    lastCommit: light.headRefOid,
  })

const LIGHT_FIELDS =
  'headRefOid baseRefName updatedAt state isDraft reviewDecision comments { totalCount } reviews { totalCount } commits { totalCount } reviewThreads(first: 100) { nodes { comments { totalCount } } } last: commits(last: 1) { nodes { commit { statusCheckRollup { state } } } }'

export const lightQuery = (keys: readonly string[]): string => {
  const byRepo = new Map<string, number[]>()
  for (const key of keys) {
    const { owner, repo, number } = refOfKey(key)
    byRepo.set(`${owner}/${repo}`, [...(byRepo.get(`${owner}/${repo}`) ?? []), number])
  }
  const repos = [...byRepo].map(([name, numbers], position) => {
    const [owner, repo] = name.split('/')
    return `repo${position}: repository(owner: ${JSON.stringify(owner)}, name: ${JSON.stringify(repo)}) { ${numbers.map((number) => `p${number}: pullRequest(number: ${number}) { ...L }`).join(' ')} }`
  })
  return `query { ${repos.join(' ')} rateLimit { remaining } } fragment L on PullRequest { ${LIGHT_FIELDS} }`
}

