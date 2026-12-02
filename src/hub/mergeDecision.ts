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
  hasSession: boolean
  fixAttempts: number
}

export type MergeStep =
  | { do: 'done'; note: string }
  | { do: 'stop'; note: string }
  | { do: 'wait'; note: string; needsYou: boolean }
  | { do: 'fix'; why: 'conflicts' | 'behind' }
  | { do: 'ready' }
  | { do: 'merge' }

export const MAX_FIXES = 2

const wait = (note: string, needsYou = false): MergeStep => ({ do: 'wait', note, needsYou })

export const nextMergeStep = (facts: MergeFacts): MergeStep => {
  if (facts.state === 'merged') return { do: 'done', note: 'merged' }
  if (facts.state === 'closed') return { do: 'stop', note: 'the PR was closed without merging' }
  if (facts.approved === 'no') return wait('waits for your approval', true)
  if (facts.approved === 'changed') return wait('its changes differ from what you approved: review and approve again', true)
  if (facts.openParent !== null) return wait(`waits for #${facts.openParent} to merge first`)
  if (facts.mergeable === 'UNKNOWN') return wait('GitHub is still working out whether it can merge')
  const behind = facts.mergeState === 'BEHIND'
  if (facts.mergeable === 'CONFLICTING' || behind) {
    const what = behind ? 'is behind its base branch' : 'has conflicts with its base branch'
    if (facts.busy) return wait(`${what}; Claude is busy on this PR`)
    if (!facts.hasSession) return wait(`${what} and no Claude session is picked for it`, true)
    if (facts.fixAttempts >= MAX_FIXES) return { do: 'stop', note: `${what}, still, after Claude merged the base in ${MAX_FIXES} times` }
    return { do: 'fix', why: behind ? 'behind' : 'conflicts' }
  }
  if (facts.draft) return { do: 'ready' }
  if (facts.checks === 'PENDING' || facts.checks === 'EXPECTED') return wait('checks are running')
  if (facts.checks === 'FAILURE' || facts.checks === 'ERROR') return wait('checks failed', true)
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
  result: 'pushed' | 'stopped' | 'blocked'
  logicChanged: boolean
  summary: string
}

export const parseFixAnswer = (text: string): FixAnswer | null => {
  const blocks = [...text.matchAll(/\{[^{}]*"result"[^{}]*\}/g)]
  const last = blocks[blocks.length - 1]?.[0]
  if (!last) return null
  try {
    const parsed = JSON.parse(last) as Partial<FixAnswer>
    if (parsed.result !== 'pushed' && parsed.result !== 'stopped' && parsed.result !== 'blocked') return null
    return { result: parsed.result, logicChanged: parsed.logicChanged === true, summary: typeof parsed.summary === 'string' ? parsed.summary : '' }
  } catch {
    return null
  }
}

export const fixPrompt = (pr: { number: number; headRef: string; baseRef: string }, why: 'conflicts' | 'behind'): string =>
  [
    `This is the merge queue of the PR review app. PR #${pr.number} (branch \`${pr.headRef}\`) is approved by the reviewer and queued to merge into \`${pr.baseRef}\`, but it ${why === 'behind' ? 'is behind that branch' : 'has conflicts with that branch'}. Bring the base branch in, without changing what the PR does.`,
    '',
    'Steps, in this checkout:',
    '1. If the checkout has uncommitted changes to tracked files, or a merge, rebase, cherry-pick or revert in progress, change nothing and answer `blocked`.',
    `2. \`git fetch origin ${pr.baseRef}\` (a plain fetch, no depth flags), then \`git merge --no-commit origin/${pr.baseRef}\`.`,
    '3. Resolve conflicts only where the resolution is mechanical: both sides added different things next to each other (imports, list entries, new functions, docs, generated files) and both are kept as they are.',
    '4. If any conflict needs a decision about behaviour (choosing between two implementations, rewriting logic of this PR or of the base, changing what a test expects), or the build or the unit tests of the touched packages fail after the merge: run `git merge --abort`, change nothing else, and answer `stopped` with the files and the decision that is needed.',
    '5. Otherwise commit the merge and push the branch (no force push).',
    '',
    'The reviewer is not watching. End your answer with exactly one JSON object on its own line:',
    '{"result": "pushed" | "stopped" | "blocked", "logicChanged": true | false, "summary": "one or two sentences"}',
    '`logicChanged` is true when anything you did changes the behaviour of the code this PR adds or changes.',
  ].join('\n')
