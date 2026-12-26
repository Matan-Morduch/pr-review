import { type HubPr, type HubProject, treeRows } from '../hub/hub'
import { prId } from './ids'
import type { Candidate } from './autopilotWork'
import type { PreReviewFact } from './inboxTypes'

export const PREPARES_AT_ONCE = 2

export interface PrepareFacts {
  viewer: string
  /** Checks and pre-review of a PR that waits for them, by its id. */
  gates: Readonly<Record<string, PreReviewFact>>
  /** Keys that had their run, also one that failed: a commit is prepared by itself once. */
  tried: ReadonlySet<string>
  isBusy: (pr: HubPr) => boolean
  /** Reviews that Claude prepares now, in every project. */
  running: number
}

export const prepareKey = (pr: Pick<HubPr, 'repo' | 'number' | 'headSha'>): string => `prepare:${pr.repo}#${pr.number}:${pr.headSha}`

// The same wait as in the Inbox: a commit that its checks or the pre-review may still change is not worth a run.
const isSettled = (gate: PreReviewFact | undefined): boolean => !gate || (gate.checks !== 'failed' && (gate.review === 'skipped' || (gate.checks === 'green' && gate.review === 'passed')))

const stacksOf = (prs: readonly HubPr[]): HubPr[][] => {
  const stacks: HubPr[][] = []
  for (const repo of new Set(prs.map((pr) => pr.repo))) {
    for (const { pr, depth } of treeRows(prs.filter((candidate) => candidate.repo === repo))) {
      if (depth === 0) stacks.push([])
      stacks.at(-1)?.push(pr)
    }
  }
  return stacks
}

// You have something to read in this stack, or will in a moment.
const isTaken = (pr: HubPr): boolean => pr.status === 'ordering' || pr.status === 'review' || (pr.status === 'ready' && pr.prepared === true)

/** The next PR of each stack, once it is ready. One per stack, so a stack of 20 does not start 20 runs. */
export const prepareCandidates = (project: HubProject, facts: PrepareFacts): Candidate[] =>
  stacksOf(project.prs)
    .flatMap((stack): Candidate[] => {
      if (stack.some(isTaken)) return []
      const pr = stack.find((candidate) => candidate.status === 'ready' && candidate.state === 'open' && candidate.author === facts.viewer)
      if (!pr || !isSettled(facts.gates[prId(pr.repo, pr.number)]) || facts.tried.has(prepareKey(pr)) || facts.isBusy(pr)) return []
      return [{ key: prepareKey(pr), action: 'prepare', project: project.ticket, subject: `#${pr.number}`, title: `Prepare the review of #${pr.number}`, why: pr.parent === null ? 'it is ready for your review' : `#${pr.parent} is done, so it is your next review`, doing: { type: 'prepare', repo: pr.repo, number: pr.number, sha: pr.headSha } }]
    })
    .slice(0, Math.max(0, PREPARES_AT_ONCE - facts.running))
