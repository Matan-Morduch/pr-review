interface Branch {
  number: number
  headRef: string
  baseRef?: string
  headSha?: string
}

interface RestackRequest {
  pr: Branch
  onto: Branch
  ontoMerged?: boolean
}

const mergedLine = (step: RestackRequest, position: number) => {
  const { pr, onto } = step
  const base = onto.baseRef ?? 'master'
  const head = onto.headSha ?? '<its last head>'
  return `${position + 1}. PR #${pr.number}, branch \`${pr.headRef}\` — its parent PR #${onto.number} is merged into \`${base}\`, but the branch still holds #${onto.number}'s own commits (a squash or rebase merge gave \`${base}\` new ones). Run \`git rebase --onto origin/${base} ${head} ${pr.headRef}\`: it keeps only the commits made on top of #${onto.number} and drops #${onto.number}'s commits and the merges that brought them in, also when the branch forked from an older head of #${onto.number}. If \`${head}\` is not in the clone, get it with \`git fetch origin pull/${onto.number}/head\` first. If #${onto.number}'s last head is unknown, list its commits with \`gh pr view ${onto.number} --json commits\` and drop exactly those. After the push, point the PR at \`${base}\` with \`gh pr edit ${pr.number} --base ${base}\` if that is not its base already.`
}

// A branch moved earlier in this run was rewritten, so a plain rebase onto it would replay its old commits.
const restackLine = (step: RestackRequest, position: number, steps: readonly RestackRequest[]) => {
  if (step.ontoMerged) return mergedLine(step, position)
  const movedAt = steps.slice(0, position).findIndex((earlier) => earlier.pr.number === step.onto.number)
  const plain = `${position + 1}. PR #${step.pr.number}, branch \`${step.pr.headRef}\` — rebase onto \`origin/${step.onto.headRef}\` (PR #${step.onto.number})`
  return movedAt >= 0 && step.onto.headSha ? `${plain}, which step ${movedAt + 1} moved: \`git rebase --onto origin/${step.onto.headRef} ${step.onto.headSha} ${step.pr.headRef}\`.` : `${plain}.`
}

export const restackPrompt = (repo: string, steps: RestackRequest[]): string =>
  [
    `Restack these stacked PR branches of ${repo}. A parent branch got new commits or was merged, so the branches built on it are out of date.`,
    'Do them in exactly this order, one at a time:',
    '',
    ...steps.map((step, position) => restackLine(step, position, steps)),
    '',
    'For each branch:',
    '- Run `git fetch origin` first (plain fetch, no depth flags). Use the worktree that already has the branch checked out (`git worktree list`); create one only if none exists. Never switch the branch of a worktree that is checked out on something else.',
    '- Rebase onto the parent branch as it is on origin after the previous step. Resolve a conflict only when the right result is certain from the code; otherwise abort that rebase, push nothing for that branch and stop the whole run there.',
    '- Run the tests of the packages the rebase touched. If they fail because of the rebase, fix it; if you cannot, stop there.',
    '- Push with `git push --force-with-lease`. If the lease is rejected, someone else pushed: skip that branch and everything built on it, and say so.',
    'Do not change any PR base except where a step says so, do not merge, do not touch branches that are not in the list.',
    '',
    'End your reply with exactly one fenced json block, one entry per PR in the list:',
    '```json',
    '{"results":[{"pr":123,"status":"restacked | skipped | conflict | not-reached","note":"one short sentence"}]}',
    '```',
    'For "conflict" add "files": the paths in conflict, and "excerpt": the conflicting lines of both sides, 40 lines at most. Its note says what each side did, such as "S3 renamed returnInvoice, S4 still calls the old name".',
  ].join('\n')
