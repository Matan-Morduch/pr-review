import { HOOK_FIELDS, HOOK_STEPS, lastJson, QUESTION_FORMAT } from './mergeDecisions'
export interface MergeFacts {
  state: 'open' | 'merged' | 'closed'
  draft: boolean
  approved: 'yes' | 'no' | 'changed'
  openParent: number | null
  mergeable: string
  mergeState: string
  checks: string | null
  review: string | null
  busy: boolean
  fixAttempts: number
  checkFixAttempts: number
  sinceCheckFixMs: number | null
  logicChange: string | null
}

export type MergeStep =
  | { do: 'done'; note: string }
  | { do: 'drop'; note: string }
  | { do: 'stop'; note: string }
  | { do: 'wait'; note: string; needsYou: boolean }
  | { do: 'fix'; why: 'conflicts' | 'behind' }
  | { do: 'fix-checks' }
  | { do: 'judge' }
  | { do: 'ready' }
  | { do: 'merge' }

export const MAX_FIXES = 2
export const MAX_CHECK_FIXES = 3
export const SETTLE_AFTER_CHECK_FIX_MS = 3 * 60 * 1000

const wait = (note: string, needsYou = false): MergeStep => ({ do: 'wait', note, needsYou })

export const nextMergeStep = (facts: MergeFacts): MergeStep => {
  if (facts.state === 'merged') return { do: 'done', note: 'merged' }
  if (facts.state === 'closed') return { do: 'drop', note: 'closed without merging' }
  if (facts.approved === 'no') return wait('waits for your approval', true)
  if (facts.approved === 'changed') {
    if (facts.logicChange !== null) return wait(`its logic changed since you approved: review and approve again. ${facts.logicChange}`.trim(), true)
    if (facts.busy) return wait('it changed since you approved; Claude is busy on this PR')
    return { do: 'judge' }
  }
  if (facts.openParent !== null) return wait(`waits for #${facts.openParent} to merge first`)
  if (facts.mergeable === 'UNKNOWN') return wait('GitHub is still working out whether it can merge')
  const behind = facts.mergeState === 'BEHIND'
  if (facts.mergeable === 'CONFLICTING' || behind) {
    const what = behind ? 'needs an update from its base branch' : 'has conflicts with its base branch'
    if (facts.busy) return wait(`${what}; Claude is busy on this PR`)
    if (facts.fixAttempts >= MAX_FIXES) return { do: 'stop', note: `${what}, still, after Claude updated it ${MAX_FIXES} times` }
    return { do: 'fix', why: behind ? 'behind' : 'conflicts' }
  }
  if (facts.draft) return { do: 'ready' }
  if (facts.checks === 'PENDING' || facts.checks === 'EXPECTED') return wait('checks are running')
  if (facts.checks === 'FAILURE' || facts.checks === 'ERROR') {
    if (facts.busy) return wait('checks failed; Claude is busy on this PR')
    if (facts.sinceCheckFixMs !== null && facts.sinceCheckFixMs < SETTLE_AFTER_CHECK_FIX_MS) return wait('checks still show as failed right after Claude worked on them; looking again in a few minutes')
    if (facts.checkFixAttempts >= MAX_CHECK_FIXES) return { do: 'stop', note: `checks failed, still, after Claude worked on them ${MAX_CHECK_FIXES} times` }
    return { do: 'fix-checks' }
  }
  if (facts.review === 'CHANGES_REQUESTED' || facts.review === 'REVIEW_REQUIRED') return wait('GitHub needs a review approval from someone', true)
  if (facts.mergeState === 'CLEAN' || facts.mergeState === 'HAS_HOOKS') return { do: 'merge' }
  return wait(`GitHub does not allow the merge yet (${facts.mergeState.toLowerCase()})`, facts.mergeState === 'BLOCKED')
}

export const changeFingerprintInput = (files: { filename: string; status: string; patch?: string }[]): string =>
  files
    .map((file) =>
      [
        file.filename,
        file.status,
        ...(file.patch ?? '').split('\n').filter((line) => line.startsWith('+') || line.startsWith('-')),
      ].join('\n'),
    )
    .join('\n\u0000')

export interface FixAnswer {
  result: 'pushed' | 'rerun' | 'stopped' | 'blocked' | 'hook-blocked'
  logicChanged: boolean
  summary: string
}

const RESULTS: readonly FixAnswer['result'][] = ['pushed', 'rerun', 'stopped', 'blocked', 'hook-blocked']

const flatJson = (text: string): Record<string, unknown> | null => {
  const blocks = [...text.matchAll(/\{[^{}]*"result"[^{}]*\}/g)]
  const last = blocks[blocks.length - 1]?.[0]
  if (!last) return null
  try {
    return JSON.parse(last) as Record<string, unknown>
  } catch {
    return null
  }
}

export const parseFixAnswer = (text: string): FixAnswer | null => {
  const parsed = lastJson(text, 'result') ?? flatJson(text)
  if (!parsed || !RESULTS.includes(parsed.result as FixAnswer['result'])) return null
  return { result: parsed.result as FixAnswer['result'], logicChanged: parsed.logicChanged === true, summary: typeof parsed.summary === 'string' ? parsed.summary : '' }
}

const reviewerAdds = (hint: string): string[] => (hint.trim() ? ['', `The reviewer adds: ${hint.trim().slice(0, 2000)}`] : [])

// The preview dev test asks the same fix: GitHub builds no preview of a PR with merge conflicts.
const fixOpening = (pr: { number: number; headRef: string; baseRef: string }, why: 'conflicts' | 'behind', from: 'queue' | 'preview'): string =>
  from === 'preview'
    ? `This is the preview dev test of the PR review app. PR #${pr.number} (branch \`${pr.headRef}\`) has conflicts with \`${pr.baseRef}\`, so GitHub builds no preview of it and its dev test cannot start. Bring the base branch in, without changing what the PR does.`
    : `This is the merge queue of the PR review app. PR #${pr.number} (branch \`${pr.headRef}\`) is approved by the reviewer and queued to merge into \`${pr.baseRef}\`, but it ${why === 'behind' ? 'is behind that branch' : 'has conflicts with that branch'}. Bring the base branch in, without changing what the PR does.`

export const fixPrompt = (pr: { number: number; headRef: string; baseRef: string }, why: 'conflicts' | 'behind', hint = '', from: 'queue' | 'preview' = 'queue'): string =>
  [
    fixOpening(pr, why, from),
    ...reviewerAdds(hint),
    '',
    'Steps, in this checkout:',
    '1. If the checkout has uncommitted changes to tracked files, or a merge, rebase, cherry-pick or revert in progress, change nothing and answer `blocked`.',
    `2. \`git fetch origin ${pr.baseRef}\` (a plain fetch, no depth flags), then \`git merge --no-commit origin/${pr.baseRef}\`.`,
    '3. Resolve every conflict whose resolution leaves what this PR does unchanged, and what the base branch does unchanged. Read both sides and the merge base of each conflicted file (`git diff`, `git show :1:<file>`, `:2:`, `:3:`). That covers, for example:',
    '   - both sides added entries to the same list, enum, registry or map (feature flag names, routes, DI wiring, error codes, translations): keep all of them, in the order the file uses (sorted lists stay sorted), and fix a duplicate name or number by keeping the base value and renumbering this PR\'s new entry;',
    '   - imports, formatting, comments, docs, changelogs, and code both sides added next to each other;',
    '   - the base renamed, moved or changed the signature of something this PR uses: update this PR\'s code to the new name, place or signature, the same call it made before;',
    '   - a generated file or a lock file: take the base version and regenerate it with the repository\'s own command, instead of editing it by hand;',
    '   - a test fixture or a test helper both sides changed, when both changes can live together.',
    '4. Stop only when the resolution needs a decision about behaviour: choosing between two implementations of the same thing, changing the business logic of this PR or of the base, or changing what a test expects about behaviour. Also stop when the build or the unit tests of the touched packages fail after the merge and the failure is not a rename/signature follow-up from step 3. Also stop when a hook or a plugin refuses to let you read or edit a conflicted file: do not work around it. To stop: run `git merge --abort`, change nothing else, and answer `stopped` with the files and the decision that is needed.',
    '5. Otherwise commit the merge and push the branch (no force push).',
    ...HOOK_STEPS.map((step) => `   ${step}`),
    '',
    'The reviewer is not watching. End your answer with exactly one JSON object on its own line:',
    '{"result": "pushed" | "stopped" | "blocked" | "hook-blocked", "logicChanged": true | false, "summary": "one or two sentences"}',
    '`logicChanged` is true when anything you did changes the behaviour of the code this PR adds or changes.',
    ...QUESTION_FORMAT,
    `With \`hook-blocked\`, add: ${HOOK_FIELDS}.`,
  ].join('\n')

export const checkFixPrompt = (pr: { number: number; headRef: string; baseRef: string }, attempt: number, hint = ''): string =>
  [
    `This is the merge queue of the PR review app. PR #${pr.number} (branch \`${pr.headRef}\`) is approved by the reviewer and queued to merge into \`${pr.baseRef}\`, but its checks failed. Get them green so it can merge. This is attempt ${attempt} of ${MAX_CHECK_FIXES}.`,
    ...reviewerAdds(hint),
    '',
    'Steps, in this checkout:',
    '1. If the checkout has uncommitted changes to tracked files, or a merge, rebase, cherry-pick or revert in progress, change nothing and answer `blocked`.',
    `2. \`git fetch origin ${pr.headRef}\` (a plain fetch, no depth flags) and make sure the checkout is on \`${pr.headRef}\` at the commit GitHub has; fast-forward it when it is behind.`,
    `3. Find what failed: \`gh pr checks ${pr.number}\`, then the log of each failed job (\`gh run view <run id> --log-failed\`). Read the real error, not only the job name.`,
    '4. When the failure is not caused by this PR (a flaky test, a timeout, a runner or network problem, a failure that is also on the base branch): rerun only the failed jobs (`gh run rerun <run id> --failed`), change no code and answer `rerun`.',
    '5. When this PR causes it: fix the cause with the smallest change. That covers lint and formatting, compile errors, generated files that must be regenerated, and a test that has to follow a rename, a move or a signature change this PR made. Follow the repository rules, run the failing check locally when you can, commit in the repository\'s commit format and push the branch (no force push).',
    '6. When getting green would mean changing how the code of this PR behaves, changing what a test expects about behaviour, choosing between two behaviours, skipping or deleting a test, or you cannot find the cause: push nothing, undo what you tried and answer `stopped` with what you found.',
    '',
    'Never merge the pull request yourself and never touch the base branch. The reviewer is not watching. End your answer with exactly one JSON object on its own line:',
    '{"result": "pushed" | "rerun" | "stopped" | "blocked", "logicChanged": true | false, "summary": "one or two sentences: what failed and what you did"}',
    '`logicChanged` is true when anything you pushed changes the behaviour of the code this PR adds or changes.',
  ].join('\n')

export type CheckFixOutcome = { keep: 'approval'; note: string } | { keep: 'nothing'; note: string } | { stop: true; note: string }

export const afterCheckFix = (answer: FixAnswer | null, raw: string): CheckFixOutcome => {
  if (!answer) return { stop: true, note: `Claude could not work on the failed checks: ${raw.slice(0, 200) || 'no answer'}` }
  const said = answer.summary.trim()
  if (answer.result === 'blocked') return { keep: 'nothing', note: `checks failed and somebody works in the folder of this PR, trying again later. ${said}`.trim() }
  if (answer.result === 'stopped') return { stop: true, note: `checks failed and Claude stopped: getting them green needs a decision from you. ${said}`.trim() }
  if (answer.result === 'rerun') return { keep: 'nothing', note: `Claude reran the failed checks: not caused by this PR. ${said}`.trim() }
  if (answer.logicChanged) return { keep: 'nothing', note: `Claude pushed a fix for the failed checks that changes behaviour: review and approve again. ${said}`.trim() }
  return { keep: 'approval', note: `Claude pushed a fix for the failed checks; they are running again. ${said}`.trim() }
}

export const judgePrompt = (pr: { number: number; headRef: string; baseRef: string }, approvedSha: string, headSha: string): string =>
  [
    `This is the merge queue of the PR review app. The reviewer approved PR #${pr.number} (branch \`${pr.headRef}\`, into \`${pr.baseRef}\`) at commit ${approvedSha}. The branch is now at ${headSha}. Decide whether what this PR changes is still what the reviewer approved. Change nothing: no edit, no commit, no push.`,
    '',
    `1. \`git fetch origin ${pr.headRef} ${pr.baseRef}\` (a plain fetch, no depth flags).`,
    `2. Compare the PR's own change then and now: its diff against the base at ${approvedSha} with its diff against the base at ${headSha} (\`git range-diff\`, or diff the two diffs). What only arrived because the base branch was merged in is not a change of this PR.`,
    '3. Answer `"logicChanged": false` only when every difference is one of these: formatting or whitespace, comments, import order, a rename or a move with no change in behaviour, generated files and lock files, a conflict resolution that keeps both sides as they were, or a test edit that only follows such a rename or move.',
    '4. Anything else is a logic change: a condition, a value, a call added, removed or reordered, an error handled differently, a test that expects something else, a test skipped or deleted. When you are not sure, it is a logic change.',
    '',
    'End your answer with exactly one JSON object on its own line:',
    '{"logicChanged": true | false, "summary": "what differs from the approved commit, one or two sentences"}',
  ].join('\n')

export const parseJudgeAnswer = (text: string): { logicChanged: boolean; summary: string } | null => {
  const blocks = [...text.matchAll(/\{[^{}]*"logicChanged"[^{}]*\}/g)]
  const last = blocks[blocks.length - 1]?.[0]
  if (!last) return null
  try {
    const parsed = JSON.parse(last) as { logicChanged?: unknown; summary?: unknown }
    if (typeof parsed.logicChanged !== 'boolean') return null
    return { logicChanged: parsed.logicChanged, summary: typeof parsed.summary === 'string' ? parsed.summary : '' }
  } catch {
    return null
  }
}
