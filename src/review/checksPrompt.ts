export const CHECKS_PROMPT = (number: number, branch: string): string =>
  [
    `The checks of PR #${number} (branch \`${branch}\`) failed. Get them green.`,
    `1. \`git fetch origin ${branch}\` and make sure the checkout is on it, with no uncommitted changes. If someone works there, change nothing and say so.`,
    `2. Find what failed: \`gh pr checks ${number}\`, then the log of each failed job (\`gh run view <run id> --log-failed\`).`,
    '3. When this PR did not cause it (a flaky test, a timeout, a runner problem, a failure that is also on the base branch): rerun only the failed jobs (`gh run rerun <run id> --failed`) and change no code.',
    '4. When this PR caused it: fix the cause with the smallest change, run the failing check locally when you can, commit and push (no force push).',
    '5. When getting green would change how the code behaves or what a test expects: push nothing and tell me what you found.',
    'Never merge the pull request and never mark it ready. Answer in two sentences: what failed and what you did.',
  ].join('\n')
