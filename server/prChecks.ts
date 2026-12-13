import type { PrRef } from '../src/lib/prRef.ts'
import { githubToken } from './store.ts'

export interface PrGithubFacts {
  checks: string | null
  reviewDecision: string | null
  viewer: string | null
}

const NAME = /^[A-Za-z0-9._-]+$/
const UNKNOWN: PrGithubFacts = { checks: null, reviewDecision: null, viewer: null }

interface Answer {
  data?: { viewer?: { login: string }; repository?: { pullRequest?: { reviewDecision: string | null; commits: { nodes: { commit: { statusCheckRollup: { state: string } | null } }[] } } | null } | null }
}

// Only decorates the page, so a failure here must never keep the PR from loading.
export const loadPrChecks = async (ref: PrRef): Promise<PrGithubFacts> => {
  if (!NAME.test(ref.owner) || !NAME.test(ref.repo) || !Number.isInteger(ref.number)) return UNKNOWN
  const query = `query { viewer { login } repository(owner: "${ref.owner}", name: "${ref.repo}") { pullRequest(number: ${ref.number}) { reviewDecision commits(last: 1) { nodes { commit { statusCheckRollup { state } } } } } } }`
  try {
    const response = await fetch('https://api.github.com/graphql', {
      method: 'POST',
      headers: { Authorization: `Bearer ${await githubToken()}`, 'Content-Type': 'application/json', 'User-Agent': 'pr-review-local' },
      body: JSON.stringify({ query }),
    })
    if (!response.ok) return UNKNOWN
    const { data } = (await response.json()) as Answer
    const pr = data?.repository?.pullRequest
    return { checks: pr?.commits.nodes[0]?.commit.statusCheckRollup?.state ?? null, reviewDecision: pr?.reviewDecision ?? null, viewer: data?.viewer?.login ?? null }
  } catch {
    return UNKNOWN
  }
}
