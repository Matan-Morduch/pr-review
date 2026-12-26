import { registerTimer } from './timers.ts'
import { events } from './events.ts'
import { hubNow } from './hub.ts'
import { recentEntries, withoutOver } from '../src/work/mergeView.ts'
import { createHash } from 'node:crypto'
import path from 'node:path'
import { currentRun, mergeQueueRun, type OnFinish, startRun } from './claude.ts'
import { hostOfPr } from './machines.ts'
import { DATA_DIR, githubToken, HttpError, readJson, writeJson } from './store.ts'
import { afterCheckFix, changeFingerprintInput, checkFixPrompt, fixPrompt, judgePrompt, MAX_CHECK_FIXES, type MergeFacts, nextMergeStep, parseFixAnswer, parseJudgeAnswer } from '../src/hub/mergeDecision.ts'
import type { PrRef } from '../src/lib/prRef.ts'
import { decisionOf, type HookDecision, type MergeDecision, noteOf } from '../src/hub/mergeDecisions.ts'
import { commitPastHook, type HookCommitPlace, hookOfferOf } from './mergeHook.ts'

const FILE = path.join(DATA_DIR, 'merge-queue.json')
const CHECK_EVERY_MS = 60_000

export interface MergeEntry {
  key: string
  owner: string
  repo: string
  number: number
  title: string
  queuedAt: string
  state: 'queued' | 'merged' | 'stopped'
  note: string
  needsYou: boolean
  checkedAt: string | null
  mergedAt?: string | null
  approvedChange: string
  fixAttempts: number
  fixing: string | null
  checkFixAttempts?: number
  checkFixAt?: string | null
  judged?: { sha: string; logicChange: string } | null
  hint?: string
  lastFix?: string
  decision?: MergeDecision | null
}

const keyOf = (ref: PrRef) => `${ref.owner}/${ref.repo}#${ref.number}`.toLowerCase()

const readQueue = async (): Promise<MergeEntry[]> => ((await readJson(FILE)) as { entries?: MergeEntry[] } | null)?.entries ?? []

let writing: Promise<unknown> = Promise.resolve()
const changeQueue = (change: (entries: MergeEntry[]) => MergeEntry[]): Promise<MergeEntry[]> => {
  const next = writing.then(async () => {
    const entries = recentEntries(change(await readQueue()), Date.now())
    await writeJson(FILE, { entries })
    return entries
  })
  writing = next.catch(() => undefined)
  return next
}

const changeEntry = (key: string, change: Partial<MergeEntry>) =>
  changeQueue((entries) => entries.map((entry) => (entry.key === key ? { ...entry, ...change, checkedAt: new Date().toISOString(), mergedAt: change.state === 'merged' && entry.state !== 'merged' ? new Date().toISOString() : entry.mergedAt } : entry)))

const github = async <T>(apiPath: string, init: { method?: string; body?: unknown } = {}): Promise<T> => {
  const response = await fetch(`https://api.github.com${apiPath}`, {
    method: init.method ?? 'GET',
    headers: {
      Authorization: `Bearer ${await githubToken()}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'pr-review-local',
      ...(init.body === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
    ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
  })
  const payload = (await response.json().catch(() => null)) as (T & { message?: string; errors?: { message: string }[]; data?: unknown }) | null
  if (!response.ok || payload === null) throw new Error(payload?.message ?? `GitHub answered ${response.status} for ${apiPath}`)
  if (apiPath === '/graphql' && payload.errors?.length) throw new Error(payload.errors[0].message)
  return payload
}

interface PrNode {
  id: string
  title: string
  state: 'OPEN' | 'MERGED' | 'CLOSED'
  isDraft: boolean
  baseRefName: string
  headRefName: string
  headRefOid: string
  mergeable: string
  mergeStateStatus: string
  reviewDecision: string | null
  author: { login: string } | null
  commits: { nodes: { commit: { statusCheckRollup: { state: string } | null } }[] }
}

const NAME = /^[A-Za-z0-9._-]+$/

const loadPr = async (ref: PrRef) => {
  if (!NAME.test(ref.owner) || !NAME.test(ref.repo) || !Number.isInteger(ref.number)) throw new HttpError(400, 'Invalid PR')
  const query = `query { viewer { login } repository(owner: "${ref.owner}", name: "${ref.repo}") { pullRequest(number: ${ref.number}) { id title state isDraft baseRefName headRefName headRefOid mergeable mergeStateStatus reviewDecision author { login } commits(last: 1) { nodes { commit { statusCheckRollup { state } } } } } } }`
  const { data } = await github<{ data: { viewer: { login: string }; repository: { pullRequest: PrNode | null } | null } }>('/graphql', { method: 'POST', body: { query } })
  const pr = data.repository?.pullRequest
  if (!pr) throw new HttpError(404, 'PR not found')
  return { pr, viewer: data.viewer.login }
}

const changeFingerprint = async (ref: PrRef): Promise<string> => {
  const files: { filename: string; status: string; patch?: string }[] = []
  for (let page = 1; page <= 30; page++) {
    const batch = await github<{ filename: string; status: string; patch?: string }[]>(`/repos/${ref.owner}/${ref.repo}/pulls/${ref.number}/files?per_page=100&page=${page}`)
    files.push(...batch)
    if (batch.length < 100) break
  }
  return createHash('sha256').update(changeFingerprintInput(files)).digest('hex')
}

interface StoredReview {
  approval?: { sha: string } | null
  target?: { cwd: string; sessionId: string } | null
}

const readReview = async (ref: PrRef) => (await readJson(path.join(DATA_DIR, `${ref.owner}__${ref.repo}__${ref.number}.review.json`))) as StoredReview | null

const openParentOf = async (ref: PrRef, baseRef: string): Promise<number | null> => {
  const open = await github<{ number: number }[]>(`/repos/${ref.owner}/${ref.repo}/pulls?state=open&head=${encodeURIComponent(`${ref.owner}:${baseRef}`)}&per_page=5`)
  return open[0]?.number ?? null
}

interface FixFollowUp {
  type: 'merge-fix'
  ref: PrRef
  what?: 'checks' | 'judge'
  sha?: string
}

export interface QueueSession {
  cwd: string
  sessionId: string
}

let sessionFor: (ref: PrRef, headRef: string) => Promise<QueueSession> = async () => {
  throw new Error('the app cannot start Claude here')
}
export const onQueueNeedsSession = (find: (ref: PrRef, headRef: string) => Promise<QueueSession>) => {
  sessionFor = find
}

let afterMerge: (ref: PrRef, mergeSha: string | null) => Promise<void> = async () => undefined
export const onQueueMerged = (follow: (ref: PrRef, mergeSha: string | null) => Promise<void>) => {
  afterMerge = follow
}

const merged = async (ref: PrRef, note: string, mergeSha: string | null): Promise<void> => {
  const key = keyOf(ref)
  await changeEntry(key, { state: 'merged', note, needsYou: false })
  await afterMerge(ref, mergeSha).catch((error: unknown) => console.error(`[pr-review] ${key} merged, but its rollout could not be watched yet`, error))
}

export const isMergeFixFollowUp = (value: unknown): value is FixFollowUp => {
  const followUp = value as Partial<FixFollowUp> | null
  const ref = followUp?.ref
  return typeof followUp === 'object' && followUp !== null && followUp.type === 'merge-fix' && typeof ref === 'object' && ref !== null && typeof ref.owner === 'string' && typeof ref.repo === 'string' && typeof ref.number === 'number'
}

const afterChecksFix = async (ref: PrRef, status: string, result: string): Promise<void> => {
  const key = keyOf(ref)
  const outcome = afterCheckFix(status === 'done' ? parseFixAnswer(result) : null, result)
  const at = new Date().toISOString()
  if ('stop' in outcome) return void (await changeEntry(key, { state: 'stopped', needsYou: true, note: outcome.note.slice(0, 400), fixing: null, checkFixAt: at }))
  const approvedChange = outcome.keep === 'approval' ? await changeFingerprint(ref).catch(() => null) : null
  await changeEntry(key, { note: outcome.note.slice(0, 400), lastFix: outcome.note.slice(0, 600), fixing: null, checkFixAt: at, ...(approvedChange ? { approvedChange } : {}) })
  console.log(`[pr-review] ${key} merge queue: ${outcome.note.slice(0, 160)}`)
}

const afterJudge = async (ref: PrRef, sha: string, status: string, result: string): Promise<void> => {
  const key = keyOf(ref)
  const verdict = status === 'done' ? parseJudgeAnswer(result) : null
  const head = (await loadPr(ref)).pr.headRefOid
  if (head !== sha) return void (await changeEntry(key, { fixing: null, note: 'it changed again while Claude was comparing it with what you approved; comparing again' }))
  if (verdict && !verdict.logicChanged) {
    const approvedChange = await changeFingerprint(ref)
    console.log(`[pr-review] ${key} merge queue: no logic change since the approval (${verdict.summary.slice(0, 160)})`)
    return void (await changeEntry(key, { fixing: null, approvedChange, judged: null, needsYou: false, note: `changed since you approved, but not in its logic, so your approval stands. ${verdict.summary}`.trim().slice(0, 400) }))
  }
  const logicChange = (verdict ? verdict.summary : `Claude could not compare it: ${result.slice(0, 160) || 'no answer'}`).slice(0, 300)
  await changeEntry(key, { fixing: null, judged: { sha, logicChange } })
}

export const afterMergeFix =
  ({ ref, what, sha }: FixFollowUp): OnFinish =>
  (status, result) => {
    const key = keyOf(ref)
    if (what === 'judge') {
      void afterJudge(ref, sha ?? '', status, result)
        .then(() => checkOne(key))
        .catch((error: unknown) => console.error(`[pr-review] ${key} merge queue`, error))
      return
    }
    if (what === 'checks') {
      void afterChecksFix(ref, status, result)
        .then(() => checkOne(key))
        .catch((error: unknown) => console.error(`[pr-review] ${key} merge queue`, error))
      return
    }
    const answer = status === 'done' ? parseFixAnswer(result) : null
    const change: Partial<MergeEntry> = !answer
      ? { state: 'stopped', needsYou: true, note: `Claude could not merge the base branch in: ${result.slice(0, 200) || 'no answer'}` }
      : answer.result === 'blocked'
        ? { note: `somebody works in the folder of this PR, trying again later. ${answer.summary}`.trim() }
        : answer.result === 'stopped' || answer.result === 'hook-blocked' || answer.logicChanged
          ? { state: 'stopped', needsYou: true, note: `Claude stopped: merging the base branch in needs a decision from you. ${answer.summary}`.trim() }
          : { note: `Claude merged the base branch in. ${answer.summary}`.trim() }
    const stopped = change.state === 'stopped' && answer !== null
    void (stopped ? decisionFor(ref, result) : Promise.resolve(null))
      .then((decision) => changeEntry(key, { ...change, ...(decision ? { note: noteOf(decision) } : {}), decision, fixing: null, lastFix: answer?.summary || undefined }))
      .then(() => checkOne(key))
      .catch((error: unknown) => console.error(`[pr-review] ${key} merge queue`, error))
  }

// The preview dev test's Fix conflicts with Claude: the queue's own conflict fix and run policy, in the PR's session, on your own PR only.
export const fixConflictsFor = async (ref: PrRef, onFinish: OnFinish, followUp: unknown): Promise<{ run: string; id: string }> => {
  const key = keyOf(ref)
  const [{ pr, viewer }, review] = await Promise.all([loadPr(ref), readReview(ref)])
  if (pr.state !== 'OPEN') throw new HttpError(409, 'This PR is not open')
  if (pr.author?.login !== viewer) throw new HttpError(403, 'Only your own PRs get their conflicts fixed from here')
  if (currentRun(key)?.status === 'running') throw new HttpError(409, 'Claude is already working on this PR. Try again when it is done.')
  const target =
    review?.target ??
    (await sessionFor(ref, pr.headRefName).catch((error: unknown) => {
      throw new HttpError(409, `Claude could not start on this PR: ${error instanceof Error ? error.message : String(error)}`)
    }))
  const started = startRun(key, mergeQueueRun(fixPrompt({ number: ref.number, headRef: pr.headRefName, baseRef: pr.baseRefName }, 'conflicts', '', 'preview'), target, hostOfPr(ref), 'merge-fix'), onFinish, followUp)
  console.log(`[pr-review] ${key} preview dev test: asked Claude to merge ${pr.baseRefName} in (conflicts)`)
  return { run: key, id: started.id }
}

const placeOf = async (ref: PrRef): Promise<HookCommitPlace & { baseRef: string }> => {
  const [{ pr }, review] = await Promise.all([loadPr(ref), readReview(ref)])
  const target = (review?.target ?? null) as { cwd: string; worktree?: string | null } | null
  if (!target) throw new HttpError(409, 'This PR has no folder on a machine')
  return { host: hostOfPr(ref), cwd: target.worktree || target.cwd, branch: pr.headRefName, baseRef: pr.baseRefName }
}

const decisionFor = async (ref: PrRef, result: string): Promise<MergeDecision | null> => {
  const place = await placeOf(ref).catch(() => null)
  const decision = decisionOf(result, place?.baseRef ?? 'the base branch')
  if (decision?.kind !== 'hook') return decision
  const offer = place ? await hookOfferOf(decision, place) : { commit: false as const, why: 'The app could not find the folder of this PR, so it could not check the merge.' }
  return { ...decision, offer }
}

const checkOne = async (key: string): Promise<void> => {
  const entry = (await readQueue()).find((candidate) => candidate.key === key)
  if (!entry || entry.state === 'merged' || entry.fixing) return
  const ref: PrRef = { owner: entry.owner, repo: entry.repo, number: entry.number }
  const { pr } = await loadPr(ref)
  // A stopped merge waits for you, unless the PR was merged or closed on GitHub meanwhile.
  if (entry.state === 'stopped' && pr.state === 'OPEN') return
  const review = await readReview(ref)
  const state = pr.state === 'MERGED' ? ('merged' as const) : pr.state === 'CLOSED' ? ('closed' as const) : ('open' as const)
  const sameChange = async () => review?.approval?.sha === pr.headRefOid || (await changeFingerprint(ref)) === entry.approvedChange
  const approved = state !== 'open' ? ('yes' as const) : !review?.approval ? ('no' as const) : (await sameChange()) ? ('yes' as const) : ('changed' as const)
  const facts: MergeFacts = {
    state,
    draft: pr.isDraft,
    approved,
    openParent: state === 'open' ? await openParentOf(ref, pr.baseRefName) : null,
    mergeable: pr.mergeable,
    mergeState: pr.mergeStateStatus,
    checks: pr.commits.nodes[0]?.commit.statusCheckRollup?.state ?? null,
    review: pr.reviewDecision,
    busy: currentRun(key)?.status === 'running',
    fixAttempts: entry.fixAttempts,
    checkFixAttempts: entry.checkFixAttempts ?? 0,
    sinceCheckFixMs: entry.checkFixAt ? Date.now() - Date.parse(entry.checkFixAt) : null,
    logicChange: entry.judged && entry.judged.sha === pr.headRefOid ? entry.judged.logicChange : null,
  }
  const step = nextMergeStep(facts)
  if (step.do === 'done') return merged(ref, step.note, null)
  if (step.do === 'drop') {
    events.note({ type: 'merge.dropped', by: 'app', pr: key, text: `#${ref.number} does not merge any more: ${step.note}`, data: { title: pr.title } })
    return void (await changeQueue((entries) => entries.filter((candidate) => candidate.key !== key)))
  }
  if (step.do === 'stop') events.note({ type: 'merge.stopped', pr: key, text: `Merge of #${ref.number} stopped: ${step.note}`, data: { title: pr.title } })
  if (step.do === 'stop') return void (await changeEntry(key, { state: 'stopped', note: entry.lastFix ? `${step.note}.\nClaude’s last try: ${entry.lastFix}` : step.note, needsYou: true }))
  if (step.do === 'wait') return void (await changeEntry(key, { note: step.note, needsYou: step.needsYou }))
  if (step.do === 'ready') {
    await github('/graphql', { method: 'POST', body: { query: `mutation { markPullRequestReadyForReview(input: { pullRequestId: "${pr.id}" }) { pullRequest { isDraft } } }` } })
    console.log(`[pr-review] ${key} merge queue: marked ready for review`)
    return void (await changeEntry(key, { note: 'marked ready for review; checks are starting', needsYou: false }))
  }
  if (step.do === 'judge') {
    const approvedSha = review?.approval?.sha
    if (!approvedSha) return
    const target = review?.target ?? (await sessionFor(ref, pr.headRefName))
    const followUp: FixFollowUp = { type: 'merge-fix', ref, what: 'judge', sha: pr.headRefOid }
    const started = startRun(
      key,
      mergeQueueRun(judgePrompt({ number: ref.number, headRef: pr.headRefName, baseRef: pr.baseRefName }, approvedSha, pr.headRefOid), target, hostOfPr(ref), 'merge-judge'),
      afterMergeFix(followUp),
      followUp,
    )
    console.log(`[pr-review] ${key} merge queue: asked Claude whether the change since the approval touches logic`)
    return void (await changeEntry(key, { fixing: started.id, needsYou: false, note: 'it changed since you approved; Claude is checking whether the logic changed' }))
  }
  if (step.do === 'fix-checks') {
    const target = review?.target ?? (await sessionFor(ref, pr.headRefName))
    const attempt = (entry.checkFixAttempts ?? 0) + 1
    const followUp: FixFollowUp = { type: 'merge-fix', ref, what: 'checks' }
    const started = startRun(
      key,
      mergeQueueRun(checkFixPrompt({ number: ref.number, headRef: pr.headRefName, baseRef: pr.baseRefName }, attempt, entry.hint ?? ''), target, hostOfPr(ref), 'merge-checks'),
      afterMergeFix(followUp),
      followUp,
    )
    console.log(`[pr-review] ${key} merge queue: asked Claude to get the failed checks green (attempt ${attempt})`)
    return void (await changeEntry(key, { fixing: started.id, checkFixAttempts: attempt, checkFixAt: new Date().toISOString(), needsYou: false, note: `checks failed; Claude is working on them (try ${attempt} of ${MAX_CHECK_FIXES})` }))
  }
  if (step.do === 'fix') {
    const target = review?.target ?? (await sessionFor(ref, pr.headRefName))
    const followUp: FixFollowUp = { type: 'merge-fix', ref }
    const started = startRun(
      key,
      mergeQueueRun(fixPrompt({ number: ref.number, headRef: pr.headRefName, baseRef: pr.baseRefName }, step.why, entry.hint ?? ''), target, hostOfPr(ref), 'merge-fix'),
      afterMergeFix(followUp),
      followUp,
    )
    console.log(`[pr-review] ${key} merge queue: asked Claude to merge ${pr.baseRefName} in (${step.why})`)
    return void (await changeEntry(key, { fixing: started.id, fixAttempts: entry.fixAttempts + 1, needsYou: false, note: `Claude is merging ${pr.baseRefName} in (${step.why})` }))
  }
  const answer = await github<{ sha?: string }>(`/repos/${ref.owner}/${ref.repo}/pulls/${ref.number}/merge`, { method: 'PUT', body: { merge_method: 'squash', sha: pr.headRefOid } })
  console.log(`[pr-review] ${key} merge queue: merged into ${pr.baseRefName}`)
  events.note({ type: 'merge.merged', pr: key, where: 'github', text: `Merged #${ref.number} into ${pr.baseRefName}`, url: `https://github.com/${ref.owner}/${ref.repo}/pull/${ref.number}`, data: { title: pr.title } })
  await merged(ref, `merged into ${pr.baseRefName}`, answer.sha ?? null)
}

let checking = false

const checkAll = async () => {
  if (checking) return
  checking = true
  try {
    for (const entry of await readQueue()) {
      if (entry.state === 'merged') continue
      if (entry.fixing && currentRun(entry.key)?.id !== entry.fixing) await changeEntry(entry.key, { fixing: null })
      await checkOne(entry.key).catch((error: unknown) =>
        entry.state === 'stopped' ? undefined : changeEntry(entry.key, { note: `could not check: ${error instanceof Error ? error.message : String(error)}`.slice(0, 240) }).catch(() => undefined),
      )
    }
  } finally {
    checking = false
  }
}

registerTimer({ name: 'merge-queue', label: 'Merge queue', everyMs: CHECK_EVERY_MS, safety: 'outward', run: checkAll })

export const listMergeQueue = async () => ({ entries: withoutOver(recentEntries(await readQueue(), Date.now()), (hubNow()?.projects ?? []).flatMap((project) => project.prs)) })

export const queueMerge = async (ref: PrRef) => {
  const key = keyOf(ref)
  const [{ pr, viewer }, review] = await Promise.all([loadPr(ref), readReview(ref)])
  if (pr.state !== 'OPEN') throw new HttpError(409, 'This PR is not open')
  if (pr.author?.login !== viewer) throw new HttpError(403, 'Only your own PRs can be queued to merge')
  if (review?.approval?.sha !== pr.headRefOid) throw new HttpError(409, 'Approve the PR at its current commit first')
  const approvedChange = await changeFingerprint(ref)
  const entry: MergeEntry = {
    key,
    owner: ref.owner,
    repo: ref.repo,
    number: ref.number,
    title: pr.title,
    queuedAt: new Date().toISOString(),
    state: 'queued',
    note: 'queued',
    needsYou: false,
    checkedAt: null,
    approvedChange,
    fixAttempts: 0,
    fixing: null,
  }
  await changeQueue((entries) => [...entries.filter((candidate) => candidate.key !== key), entry])
  events.note({ type: 'merge.queued', pr: key, text: `#${ref.number} waits to merge`, data: { title: pr.title } })
  void checkOne(key).catch((error: unknown) => changeEntry(key, { note: `could not check: ${error instanceof Error ? error.message : String(error)}`.slice(0, 240) }))
  return listMergeQueue()
}

const MAX_HINT = 2000

export const retryMerge = async (ref: PrRef, body: Record<string, unknown>) => {
  const key = keyOf(ref)
  const entry = (await readQueue()).find((candidate) => candidate.key === key)
  if (!entry) throw new HttpError(404, 'This PR is not in the merge queue')
  if (entry.state === 'merged') throw new HttpError(409, 'It is merged already')
  const hint = typeof body.hint === 'string' ? body.hint.trim().slice(0, MAX_HINT) : ''
  await changeEntry(key, { state: 'queued', needsYou: false, fixAttempts: 0, checkFixAttempts: 0, checkFixAt: null, fixing: null, hint, decision: null, note: hint ? 'trying again with your note' : 'trying again' })
  void checkOne(key).catch((error: unknown) => changeEntry(key, { note: `could not check: ${error instanceof Error ? error.message : String(error)}`.slice(0, 240) }))
  return listMergeQueue()
}

export const commitMergePastHook = async (ref: PrRef, body: Record<string, unknown>) => {
  const key = keyOf(ref)
  const entry = (await readQueue()).find((candidate) => candidate.key === key)
  const decision = entry?.state === 'stopped' && entry.decision?.kind === 'hook' ? entry.decision : null
  if (!decision) throw new HttpError(409, 'This merge is not stopped on a commit hook')
  if (body.tree !== decision.tree) throw new HttpError(409, 'The stopped merge changed since this page loaded. Reload and look again.')
  if (entry?.fixing || currentRun(key)?.status === 'running') throw new HttpError(409, 'Claude is working on this PR right now')
  const place = await placeOf(ref)
  if (place.baseRef !== decision.baseRef) throw new HttpError(409, `The PR now merges into ${place.baseRef}, not ${decision.baseRef}. Try again.`)
  const answer = await commitPastHook(decision, place)
  if (!answer.ok) {
    await changeEntry(key, { decision: { ...decision, offer: { commit: false, why: answer.why } } })
    throw new HttpError(409, answer.why)
  }
  events.note({ type: 'merge.hook-skipped', pr: key, where: 'github', text: hookSkippedText(ref, decision), url: `https://github.com/${ref.owner}/${ref.repo}/pull/${ref.number}`, data: { title: entry?.title ?? '', commit: answer.commit ?? '', hook: decision.hook, files: decision.paths.join(', ').slice(0, 400) } })
  console.log(`[pr-review] ${key} merge queue: committed the merge past ${decision.hook} on your decision (${answer.commit ?? ''})`)
  await changeEntry(key, { state: 'queued', needsYou: false, fixAttempts: 0, fixing: null, decision: null, hint: '', note: `you had the app commit the merge of ${decision.baseRef} past the commit hook${answer.moved ? '' : '; the folder on the machine was left as it was'}` })
  void checkOne(key).catch((error: unknown) => changeEntry(key, { note: `could not check: ${error instanceof Error ? error.message : String(error)}`.slice(0, 240) }))
  return listMergeQueue()
}

const hookSkippedText = (ref: PrRef, decision: HookDecision) =>
  `You had the app commit the merge of ${decision.baseRef} into #${ref.number} without the commit hooks. Skipped: ${decision.hook}, which failed on ${decision.paths.slice(0, 3).join(', ')}${decision.paths.length > 3 ? ` and ${decision.paths.length - 3} more` : ''}, files the merge brings in unchanged from ${decision.baseRef}. Claude reported: ${decision.summary}`.slice(0, 900)

export const cancelMerge = async (ref: PrRef) => ({ entries: await changeQueue((entries) => entries.filter((entry) => entry.key !== keyOf(ref))) })

export const closePr = async (ref: PrRef) => {
  const { pr, viewer } = await loadPr(ref)
  if (pr.state !== 'OPEN') throw new HttpError(409, 'This PR is not open')
  if (pr.author?.login !== viewer) throw new HttpError(403, 'Only your own PRs can be closed from here')
  await cancelMerge(ref)
  await github(`/repos/${ref.owner}/${ref.repo}/pulls/${ref.number}`, { method: 'PATCH', body: { state: 'closed' } })
  return listMergeQueue()
}
