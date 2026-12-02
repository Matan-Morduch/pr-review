interface Branch {
  number: number
  headRef: string
}

export const restackPrompt = (repo: string, steps: { pr: Branch; onto: Branch }[]): string =>
  [
    `Restack these stacked PR branches of ${repo}. A parent branch got new commits, so the branches built on it are behind.`,
    'Do them in exactly this order, one at a time:',
    '',
    ...steps.map(
      (step, position) =>
        `${position + 1}. PR #${step.pr.number}, branch \`${step.pr.headRef}\` — rebase onto \`origin/${step.onto.headRef}\` (PR #${step.onto.number}).`,
    ),
    '',
    'For each branch:',
    '- Run `git fetch origin` first (plain fetch, no depth flags). Use the worktree that already has the branch checked out (`git worktree list`); create one only if none exists. Never switch the branch of a worktree that is checked out on something else.',
    '- Rebase onto the parent branch as it is on origin after the previous step. Resolve a conflict only when the right result is certain from the code; otherwise abort that rebase and stop the whole run there.',
    '- Run the tests of the packages the rebase touched. If they fail because of the rebase, fix it; if you cannot, stop there.',
    '- Push with `git push --force-with-lease`. If the lease is rejected, someone else pushed: skip that branch and everything built on it, and say so.',
    'Do not change any PR base, do not merge, do not touch branches that are not in the list.',
    '',
    'End your reply with exactly one fenced json block, one entry per PR in the list:',
    '```json',
    '{"results":[{"pr":123,"status":"restacked | skipped | conflict | not-reached","note":"one short sentence"}]}',
    '```',
  ].join('\n')
