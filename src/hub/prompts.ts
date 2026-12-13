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

const restackLine = (step: RestackRequest, position: number) =>
  step.ontoMerged
    ? `${position + 1}. PR #${step.pr.number}, branch \`${step.pr.headRef}\` — its parent PR #${step.onto.number} is merged. Rebase it onto \`origin/${step.onto.baseRef ?? 'master'}\` and leave out #${step.onto.number}'s own commits: #${step.onto.number}'s last head was \`${step.onto.headSha ?? '?'}\`, so \`git rebase --onto origin/${step.onto.baseRef ?? 'master'} ${step.onto.headSha ?? '<that commit>'}\` when the branch still contains that commit; otherwise list #${step.onto.number}'s commits with \`gh pr view ${step.onto.number} --json commits\` and drop exactly those. After the push, point the PR at \`${step.onto.baseRef ?? 'master'}\` with \`gh pr edit ${step.pr.number} --base ${step.onto.baseRef ?? 'master'}\` if that is not its base already.`
    : `${position + 1}. PR #${step.pr.number}, branch \`${step.pr.headRef}\` — rebase onto \`origin/${step.onto.headRef}\` (PR #${step.onto.number}).`

export const restackPrompt = (repo: string, steps: RestackRequest[]): string =>
  [
    `Restack these stacked PR branches of ${repo}. A parent branch got new commits or was merged, so the branches built on it are out of date.`,
    'Do them in exactly this order, one at a time:',
    '',
    ...steps.map(restackLine),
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
