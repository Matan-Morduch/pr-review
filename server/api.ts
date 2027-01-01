import { terminalRoute } from './terminals.ts'
import { continueHere } from './continueHere.ts'
import { registerTimer, timerStates } from './timers.ts'
import { attachPr } from './attachedPrs.ts'
import { costsRoute } from './costs.ts'
import { events, eventsRoute } from './events.ts'
import { placeNewLines } from './placeOrder.ts'
import { prepareWith } from './prepareNext.ts'
import { prepareReview } from './prepareReview.ts'
import { pickSession } from '../src/review/sessionPick.ts'
import { placeLandedCommits } from './landedCommits.ts'
import { isPaused, noteRun } from './autopilot.ts'
import { mayPlace, withOrderUndone } from '../src/review/orderUndo.ts'
import { itemsRoute } from './items.ts'
import { autopilotRoute } from './autopilotRun.ts'
import { closeItem, loadClose, markItem } from './itemActions.ts'
import { handOver, loadHandOver } from './handOver.ts'
import { turnIntoIdea } from './turnIntoIdea.ts'
import { openStream } from './stream.ts'
import { connections } from './topics.ts'
import './watchers.ts'
import { answerReopen } from './reopen.ts'
import './fixProgress.ts'
import { movesRoute, readyToResume } from './moves.ts'
import { afterUpdate, isUpdateFollowUp, readPrWith, updateFollowUp, updatesRoute } from './updates.ts'
import { serialized } from './serialized.ts'
import { buildSlices } from './nextSlices.ts'
import { startWaitingNow } from './waitingSessions.ts'
import { changePlanReview } from './planReview.ts'
import { inboxRoute, loadOpenPrs } from './inbox.ts'
import { actingAs } from './actor.ts'
import { notifications } from './notifications.ts'
import { loadSettings, settingsRoute } from './settings.ts'
import { deployRoute } from './deploy.ts'
import { saveOwnSecret } from './ownSecret.ts'
import { setupRoute } from './setup.ts'
import { signInRoute } from './signIn.ts'
import { missedTimers } from '../src/factory/watchdog.ts'
import { activityRoute } from './activity.ts'
import { isFromAnotherSite } from './sameSite.ts'
import { sandboxRoute } from './sandbox/route.ts'
import { saveSecureAddress, secureAddress } from './secureAddress.ts'
import { runningBuild } from './buildId.ts'
import { randomUUID } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import type { IncomingMessage, ServerResponse } from 'node:http'
import path from 'node:path'
import { afterOrderRun, type OrderMode } from './afterOrder.ts'
import { afterMergeFix, cancelMerge, commitMergePastHook, retryMerge, closePr, isMergeFixFollowUp, listMergeQueue, onQueueNeedsSession, queueMerge } from './mergeQueue.ts'
import { afterReviewRun, closeFailedReview } from './afterReview.ts'
import { HELD_CHECK_MS, heldReviewRefs, noteHeld, retryHeldReview } from './heldReviews.ts'
import { loadPrChecks } from './prChecks.ts'
import { createPrGithub, keyOfPr, refOfKey } from './prGithub.ts'
import { giveStepDeps, judgeSteps, reviewStepsRoute } from './reviewSteps.ts'
import { keepSentRules, orderRulesRoute, skillForOrder, typesFirstText } from './orderRules.ts'
import { orderTryRoute } from './orderTry.ts'
import { previewsAfter } from './autoPreview.ts'
import { afterPreReviewRun, isPreReviewFollowUp, preReviewFacts, preReviewRoute } from './preReview.ts'
import { foldAuditRoute } from './foldAudit.ts'
import { afterRule, isRuleFollowUp, ruleProposalsRoute } from './ruleProposals.ts'
import { reviewNumbersRoute, withReviewNumbers } from './reviewNumbers.ts'
import { sessionContext } from './sessionContext.ts'
import { changeImprovement, listImprovements } from './improvements.ts'
import { browserMayStart, withReadyRule } from '../src/lib/runPolicy.ts'
import { activeRuns, broadcastQueued, currentRun, fromBrowser, isValidRunRequest, type OnFinish, REMOTE_PATH, resumeKeptRuns, runningKeys, type RunRequest, startRun, stopRun, subscribe, UUID } from './claude.ts'
import { endOf, stateFromGithub } from '../src/factory/prOver.ts'
import { saysPreparing } from '../src/factory/outsidePrs.ts'
import { addProject, currentFingerprint, hubNow, loadHub, orderProjects, publicConfig, qaSettings, removeProject, saveLinearKey, saveQaCreators, shownHub } from './hub.ts'
import { loadDesk, markDesk } from './desk.ts'
import { loadPriorities } from './cpuGroups.ts'
import { loadFavorites, saveFavorites } from './favorites.ts'
import { loadPinnedPrs } from './pinnedPrs.ts'
import { loadNames, saveNames } from './names.ts'
import { loadOwner } from './owner.ts'
import { loadTypeIndex } from './typeindex.ts'
import { afterExplain, EXPLAIN_PAGE_HEADERS, explainKey, isExplainFollowUp, loadExplain, readExplainPage, runExplain, stopExplain } from './explain.ts'
import { loadEvidencePlugin } from './testEvidence.ts'
import { walkthroughKind } from '../src/review/walkthroughKind.ts'
import { IMPROVE_KEY, loadImprove, markImproveNotes, resetImprove, runImprove, stopImprove } from './improve.ts'
import { DATA_DIR, forgetGithubToken, githubToken, HttpError, readJson, writeJson } from './store.ts'
import { teamSkillsRoute } from './teamSkills.ts'
import { createWorktree, listTargets, readTranscript, restoreCheckout, syncSkill, vmStatus, worktreeState } from './vm.ts'
import { formatPrRef, parsePrRef, type PrRef } from '../src/lib/prRef.ts'
import { autoViewed, withKeysViewed } from '../src/lib/imports.ts'
import { builderFindings } from '../src/lib/builderCheck.ts'
import { checkAllVpns } from './vpn.ts'
import { e2eRoute } from './featureE2eRoutes.ts'
import { afterConflictFix, isPreviewConflictFollowUp, previewTestRoute } from './previewTests.ts'
import { addBugSkills, addMachine, hostOfPr, listMachines, machineById, machineLoads, machineOfProject, machineStatuses, pinPrMachine, removeMachine, setInvestigationMachine, setMachineSettings, setPrMachine, setProjectMachine, setRepoFolder } from './machines.ts'
import { afterHandoff, afterOrchestrator, answerQuestion, isHandoffFollowUp, isOrchestratorFollowUp, listFromPr, relayOrchestratorAnswer, sendFromPr, orchestratorAction,
  sendOrchestratorHandoff, loadOrchestrator, orchestratorKey, requireTicket, runKeyOf, resetOrchestrator, runOrchestrator, stopOrchestrator } from './orchestrator.ts'
import { afterRollout, automationNotices, dismissNotice, hideRollouts, isRolloutFollowUp, loadAutomation, pollNow, recheckRollouts, saveAutomationSettings, saveHold } from './automation.ts'
import { linearPeople, loadBugDetail, loadBugFile, moveProjectTicket } from './hub.ts'
import { orchestratorRuleFor, withOrchestratorRule } from '../src/hub/orchestrator.ts'
import { sessionRefs } from '../src/factory/stackUpdate.ts'
import { planOfProject, startSessionWith, startStackUpdate } from './restack.ts'
import { restackPrompt } from '../src/hub/prompts.ts'
import { dropQueued, putQueued, queuedKeys, queuedRun } from './runQueue.ts'
import { nextQueueStep } from '../src/lib/queueStep.ts'
import { loadSlackChannels, slackChannels } from './slackChannels.ts'
import { changeFutureIdeas, loadFutureIdeas } from './futureIdeas.ts'
import { loadDecisionLog } from './decisionLog.ts'
import { loadDevtestQuestions, markDevtestQuestions } from './devtestQuestions.ts'
import './buildReview.ts'
import { afterWaits, checkWaits, endWait, isWaitFollowUp, keepWaiting, listWaits, sendPing, startWaiting } from './waits.ts'
import { placeWork } from './place.ts'
import { trackPr, trackView } from './trackPr.ts'
import { addWorkFile, promoteTask, afterAlerts, afterWork, unqueueMessage, startFreshLead, findLead, isAlertsFollowUp, createWork, investigateAlert, isWorkFollowUp, listWork, loadAgents, loadAlerts, loadWork, loadWorkSpec, readWorkFile, refreshAlerts, runKey, runStep, stopWork, ticketsForMe, updateWork } from './work.ts'
import { runTaskCommand } from './workCommand.ts'
import { prForkPrompt } from '../src/work/prompts.ts'
import { placePrSession, sessionDeps, startPrSession } from './prSession.ts'
import { afterBtw, askBtw, handSideTurns, isBtwFollowUp, listBtw, onSideAnswer, stopBtw } from './btw.ts'
import { withAnswer } from '../src/review/answers.ts'
import { listAgents } from './agents.ts'
import { serveMedia } from './media.ts'
import { productionKey, saveProductionKey } from './production.ts'
import { lastRelease, loadRelease, releaseRun, startRelease } from './release.ts'
import { readyVideo, serveVideo } from './videos.ts'
import { afterJob, devtestStates, dismissBug, rewriteReport, isJobFollowUp, jobNotices, retryAgent, listJobs, markJobSeen, onFixOpenedPr, requestJob, stopJob } from './jobs.ts'
import { markBuildersApplied, publicSkipReview, readSkipReview, saveSkipReview } from './skipReview.ts'
import { type AfterReview, isAfterReview } from '../src/review/afterReview.ts'
import { feedbackReport } from '../src/review/feedbackReport.ts'
import { emptyReview, type OrderEntry, type ReviewState } from '../src/review/types.ts'
import { GONE } from '../src/lib/goneFile.ts'
import { plainFailure } from '../src/lib/gitWords.ts'
import {
  buildTimeline,
  type RawCommit,
  type RawIssueComment,
  type RawReview,
  type RawReviewComment,
  type RawUser,
  toActor,
} from '../src/lib/timeline.ts'

const DEFAULT_REPO = process.env.PR_REVIEW_DEFAULT_REPO ?? 'anchor-g/mono'
const PAGE_SIZE = 100

// A VPN check that was just turned on answers within seconds, not at the next tick.
const withVpnCheck = <T>(view: T): T => {
  void checkAllVpns().catch((error: unknown) => console.error('[pr-review] the VPN of the machines could not be checked', error))
  return view
}

const projectOfPr = async (ref: { owner: string; repo: string; number: number }): Promise<string | null> =>
  (await loadHub(false)).projects.find((project) => project.prs.some((pr) => pr.repo === `${ref.owner}/${ref.repo}` && pr.number === ref.number))?.ticket ?? null
const MAX_PAGES = 30
const MAX_BODY_BYTES = 5 * 1024 * 1024

const github = async <T>(apiPath: string): Promise<T> => {
  const response = await fetch(`https://api.github.com${apiPath}`, {
    headers: {
      Authorization: `Bearer ${await githubToken()}`,
      Accept: 'application/vnd.github.full+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'pr-review-local',
    },
  })
  if (response.status === 401) forgetGithubToken()
  if (response.status === 404) throw new HttpError(404, 'PR not found, or your gh account cannot see that repo.')
  if (!response.ok) throw new HttpError(502, `GitHub answered ${response.status} for ${apiPath}`)
  return (await response.json()) as T
}

interface GithubPr {
  title: string
  body_html?: string
  created_at: string
  updated_at: string
  commits: number
  labels: { name: string; color: string }[]
  requested_reviewers: RawUser[]
  state: string
  draft: boolean
  merged: boolean
  merged_by?: RawUser | null
  merged_at?: string | null
  closed_at?: string | null
  html_url: string
  additions: number
  deletions: number
  changed_files: number
  user: RawUser
  base: { ref: string }
  head: { ref: string; sha: string }
}

interface GithubFile {
  filename: string
  previous_filename?: string
  status: string
  additions: number
  deletions: number
  patch?: string
}

const SHA = /^[0-9a-f]{7,64}$/
const MAX_SOURCE_BYTES = 2 * 1024 * 1024

const loadFileSource = async (ref: PrRef, filePath: string, sha: string) => {
  if (!SHA.test(sha)) throw new HttpError(400, 'Invalid commit sha')
  const segments = filePath.split('/')
  if (segments.length === 0 || segments.some((segment) => segment === '' || segment === '.' || segment === '..')) {
    throw new HttpError(400, 'Invalid file path')
  }
  const response = await fetch(
    `https://api.github.com/repos/${ref.owner}/${ref.repo}/contents/${segments.map(encodeURIComponent).join('/')}?ref=${sha}`,
    {
      headers: {
        Authorization: `Bearer ${await githubToken()}`,
        Accept: 'application/vnd.github.raw+json',
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'pr-review-local',
      },
    },
  )
  if (response.status === 404) throw new HttpError(404, GONE)
  if (!response.ok) throw new HttpError(502, `GitHub answered ${response.status} for the file content`)
  const text = await response.text()
  if (text.length > MAX_SOURCE_BYTES) throw new HttpError(413, 'File is too large to expand.')
  return { lines: text.split('\n') }
}

const fetchAll = async <T>(apiPath: string): Promise<T[]> => {
  const all: T[] = []
  for (let page = 1; page <= MAX_PAGES; page++) {
    const batch = await github<T[]>(`${apiPath}?per_page=${PAGE_SIZE}&page=${page}`)
    all.push(...batch)
    if (batch.length < PAGE_SIZE) break
  }
  return all
}

const loadConversation = async (ref: PrRef) => {
  const repo = `/repos/${ref.owner}/${ref.repo}`
  const [comments, reviews, reviewComments, commits] = await Promise.all([
    fetchAll<RawIssueComment>(`${repo}/issues/${ref.number}/comments`),
    fetchAll<RawReview>(`${repo}/pulls/${ref.number}/reviews`),
    fetchAll<RawReviewComment>(`${repo}/pulls/${ref.number}/comments`),
    fetchAll<RawCommit>(`${repo}/pulls/${ref.number}/commits`),
  ])
  const counts = { comments: comments.length, reviews: reviews.length, reviewComments: reviewComments.length, commits: commits.length, lastCommit: commits.at(-1)?.sha ?? null }
  return { items: buildTimeline({ comments, reviews, reviewComments, commits }), counts }
}

const viewedFile = (ref: PrRef) => path.join(DATA_DIR, `${ref.owner}__${ref.repo}__${ref.number}.json`)

const readViewed = async (ref: PrRef): Promise<Record<string, string[]>> => ((await readJson(viewedFile(ref))) as Record<string, string[]> | null) ?? {}

const SKILL_NAME = 'review-order'
const readSkill = skillForOrder
const readReplyRules = () => readFile(path.resolve(process.cwd(), 'skills', 'review-reply', 'SKILL.md'), 'utf8')

const DEFAULT_TRANSCRIPT_ENTRIES = 300
const MAX_TRANSCRIPT_ENTRIES = 5000

const reviewFile = (ref: PrRef) => path.join(DATA_DIR, `${ref.owner}__${ref.repo}__${ref.number}.review.json`)

const feedbackFile = (ref: PrRef) => path.join(DATA_DIR, 'feedback', `${ref.owner}__${ref.repo}__${ref.number}.md`)

const writeFeedbackReport = async (ref: PrRef) => {
  const state = { ...emptyReview(), ...((await readJson(reviewFile(ref))) as Partial<ReviewState> | null) }
  const text = feedbackReport(formatPrRef(ref), state, (await readOrderLog()) as unknown as OrderEntry[])
  const file = feedbackFile(ref)
  await mkdir(path.dirname(file), { recursive: true })
  await writeFile(file, text)
  return { path: file, notes: state.toolNotes?.length ?? 0, bytes: text.length }
}

const ORDER_LOG = path.join(DATA_DIR, 'order-log.json')
const LOCAL_STATE = path.join(DATA_DIR, 'local-state.json')

const readOrderLog = async (): Promise<Record<string, unknown>[]> => {
  const stored = (await readJson(ORDER_LOG)) as { entries?: Record<string, unknown>[] } | null
  return stored?.entries ?? []
}

const upsertOrderEntry = (entry: Record<string, unknown>) =>
  serialized(ORDER_LOG, async () => {
    if (typeof entry.id !== 'string' || entry.id === '') throw new HttpError(400, 'An order log entry needs an id')
    const entries = await readOrderLog()
    const existing = entries.find((candidate) => candidate.id === entry.id)
    const merged = existing
      ? entries.map((candidate) => (candidate === existing ? { ...candidate, ...entry } : candidate))
      : [...entries, entry]
    await writeJson(ORDER_LOG, { entries: merged })
    return { entries: merged }
  })

onFixOpenedPr(async ({ ticket, prUrl, worktree, sessionId, cwd, machine: ranOn }) => {
  const ref = parsePrRef(prUrl, DEFAULT_REPO)
  if (!ref || !REMOTE_PATH.test(worktree) || worktree.includes('..') || !REMOTE_PATH.test(cwd)) return
  const machine = (ranOn ? await machineById(ranOn) : null) ?? (await machineOfProject(ticket))
  await serialized(reviewFile(ref), async () => {
    const before = (await readJson(reviewFile(ref))) as Partial<ReviewState> | null
    if (before?.target) return
    await setPrMachine(ref, { machine: machine.id })
    await writeJson(reviewFile(ref), { ...emptyReview(), ...before, target: { cwd, worktree, sessionId, started: true }, revision: (before?.revision ?? 0) + 1 })
  })
})

onSideAnswer(async ({ ref: name, about, text, failed }) => {
  const ref = parsePrRef(name, DEFAULT_REPO)
  if (!ref) return
  await serialized(reviewFile(ref), async () => {
    const before = (await readJson(reviewFile(ref))) as ReviewState | null
    if (before) await writeJson(reviewFile(ref), { ...withAnswer({ ...emptyReview(), ...before }, about, { text, failed, at: new Date().toISOString(), side: true }), revision: (before.revision ?? 0) + 1 })
  })
})

onQueueNeedsSession(async (ref, headRef) => {
  const repo = `${ref.owner}/${ref.repo}`
  const host = hostOfPr(ref)
  const known = (await listTargets(repo, headRef, host)).worktrees[0]?.path
  const created = known ? null : await createWorktree(repo, headRef, ref.number, host)
  const tree = known ?? created?.path
  if (!tree || !REMOTE_PATH.test(tree) || tree.includes('..')) throw new Error(created?.error ?? `no checkout of ${headRef} could be created for a Claude session`)
  return serialized(reviewFile(ref), async () => {
    const before = (await readJson(reviewFile(ref))) as Partial<ReviewState> | null
    if (before?.target) return before.target
    const target = { cwd: tree, worktree: tree, sessionId: randomUUID(), started: true }
    await pinPrMachine(ref)
    await writeJson(reviewFile(ref), { ...emptyReview(), ...before, target, revision: (before?.revision ?? 0) + 1 })
    return target
  })
})

const keyOf = (ref: PrRef) => `${ref.owner}/${ref.repo}#${ref.number}`.toLowerCase()

const forkPrFromLead = async (ref: PrRef) => {
  const ticket = await projectOfPr(ref)
  const lead = ticket ? await findLead(ticket) : null
  if (!ticket || !lead) throw new HttpError(409, 'Claude has no conversation about a feature of this pull request')
  if (!lead.started) throw new HttpError(409, 'Claude has not answered in the new conversation yet. Send it a message first.')
  const repo = `${ref.owner}/${ref.repo}`
  const pr = (await loadHub(false)).projects.find((project) => project.ticket === ticket)?.prs.find((candidate) => candidate.repo === repo && candidate.number === ref.number)
  if (!pr) throw new HttpError(404, `#${ref.number} is not a pull request of ${ticket}`)
  const key = keyOf(ref)
  if (currentRun(key)?.status === 'running') throw new HttpError(409, 'Claude is already working on this PR')
  const host = lead.machine.host
  const known = (await listTargets(repo, pr.headRef, host)).worktrees[0]?.path
  const created = known ? null : await createWorktree(repo, pr.headRef, ref.number, host)
  const tree = known ?? created?.path
  if (!tree || !REMOTE_PATH.test(tree) || tree.includes('..')) throw new HttpError(502, created?.error ?? `The app could not make a folder with ${pr.headRef} on ${lead.machine.name}. Try again`)
  await setPrMachine(ref, { machine: lead.machine.id })
  const target = { cwd: tree, worktree: tree, sessionId: randomUUID(), started: true }
  const run = startRun(key, { kind: 'chat', prompt: withOrchestratorRule(prForkPrompt(pr, ticket), ticket), path: tree, sessionId: target.sessionId, forkFrom: lead.sessionId, resume: false, host })
  return { target, run }
}

startSessionWith((ref, branch) => startPrSession(ref, { branch }, sessionDeps(forkPrFromLead)))

const requireJson = async (req: IncomingMessage): Promise<Record<string, unknown>> => {
  if (!req.headers['content-type']?.startsWith('application/json')) {
    throw new HttpError(415, 'Content-Type must be application/json')
  }
  const body = await readBody(req)
  if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new HttpError(400, 'Body must be a JSON object')
  return body as Record<string, unknown>
}

const remote = async <T>(work: Promise<T>): Promise<T> => {
  try {
    return await work
  } catch (error) {
    throw new HttpError(502, plainFailure(error instanceof Error ? error.message : String(error)))
  }
}

const isViewedWire = (value: unknown): value is Record<string, string[]> =>
  typeof value === 'object' &&
  value !== null &&
  !Array.isArray(value) &&
  Object.values(value).every((keys) => Array.isArray(keys) && keys.every((key) => typeof key === 'string'))

const writeViewed = (ref: PrRef, viewed: Record<string, string[]>) => writeJson(viewedFile(ref), viewed)

const readBody = async (req: IncomingMessage): Promise<unknown> => {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > MAX_BODY_BYTES) throw new HttpError(413, 'Body too large')
    chunks.push(chunk)
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'))
  } catch {
    throw new HttpError(400, 'Body is not valid JSON')
  }
}

const requireRef = (url: URL): PrRef => {
  const ref = parsePrRef(url.searchParams.get('ref') ?? '', DEFAULT_REPO)
  if (!ref) throw new HttpError(400, 'Enter a PR number, owner/repo#123, or a GitHub PR URL.')
  return ref
}

const kindOf = (url: URL) => walkthroughKind(url.searchParams.get('kind'))

const loadPrGithub = async (ref: PrRef) => {
  const base = `/repos/${ref.owner}/${ref.repo}/pulls/${ref.number}`
  const [pr, files, seen] = await Promise.all([github<GithubPr>(base), fetchAll<GithubFile>(`${base}/files`), loadPrChecks(ref)])
  return {
    updatedAt: pr.updated_at,
    pr: {
      title: pr.title,
      bodyHtml: pr.body_html ?? '',
      createdAt: pr.created_at,
      commits: pr.commits,
      labels: pr.labels.map((label) => ({ name: label.name, color: label.color })),
      requestedReviewers: pr.requested_reviewers.map((user) => toActor(user)),
      state: stateFromGithub(pr),
      endedAt: pr.merged_at ?? pr.closed_at ?? null,
      mergedBy: pr.merged_by?.login ?? null,
      url: pr.html_url,
      author: toActor(pr.user),
      baseRef: pr.base.ref,
      headRef: pr.head.ref,
      headSha: pr.head.sha,
      additions: pr.additions,
      deletions: pr.deletions,
      changedFiles: pr.changed_files,
      checks: seen.checks,
      reviewDecision: seen.reviewDecision,
      mine: seen.viewer === null || seen.viewer === pr.user?.login,
    },
    files: files.map((file) => ({
      path: file.filename,
      previousPath: file.previous_filename ?? null,
      status: file.status,
      additions: file.additions,
      deletions: file.deletions,
      patch: file.patch ?? null,
    })),
  }
}

const prGithub = createPrGithub({
  pr: (key) => loadPrGithub(refOfKey(key)),
  conversation: (key) => loadConversation(refOfKey(key)),
})

const loadPr = async (ref: PrRef) => prAnswer(ref, await loadPrGithub(ref))

const prAnswer = async (ref: PrRef, { pr, files }: Awaited<ReturnType<typeof loadPrGithub>>) => {
  const [viewed, skip] = await Promise.all([readViewed(ref), readSkipReview()])
  const patches = files.map((file) => ({ path: file.path, patch: file.patch }))
  const importKeys = skip.imports ? autoViewed(patches, viewed, { imports: true, builders: false }) : {}
  const builderKeys = skip.builders ? autoViewed(patches, viewed, { imports: false, builders: true }) : {}
  const hasBuilderKeys = Object.keys(builderKeys).length > 0
  const startsFresh = hasBuilderKeys && !skip.buildersAppliedTo.includes(keyOf(ref)) && !(await hasReviewOrder(ref))
  if (startsFresh) await markBuildersApplied(keyOf(ref))
  const buildersApply = hasBuilderKeys && (startsFresh || skip.buildersAppliedTo.includes(keyOf(ref)))
  const autoKeys = buildersApply ? withKeysViewed(importKeys, builderKeys) : importKeys
  return {
    ref,
    pr,
    files,
    viewed: withKeysViewed(viewed, autoKeys),
    autoViewed: autoKeys,
    skipPending: buildersApply ? [] : Object.entries(builderKeys).map(([path, keys]) => ({ path, keys })),
    builderChecks: skip.builders,
    builderFindings: skip.builders ? builderFindings(patches) : [],
  }
}

// `kept`: a page opening a PR it holds nothing of takes a kept answer; it is checked behind and announced when it moved.
const keptPr = async (ref: PrRef, kept: boolean) => {
  const { value, fetchedAt } = await prGithub.pr(keyOfPr(ref), kept)
  return { ...(await prAnswer(ref, value)), fetchedAt: new Date(fetchedAt).toISOString() }
}

const keptConversation = async (ref: PrRef, kept: boolean) => {
  const { value, fetchedAt } = await prGithub.conversation(keyOfPr(ref), kept)
  return { items: value.items, fetchedAt: new Date(fetchedAt).toISOString() }
}

giveStepDeps({ loadPr, loadSource: async (ref, file, sha) => (await loadFileSource(ref, file, sha)).lines.join('\n') })

const hasReviewOrder = async (ref: PrRef) => {
  const stored = (await readJson(reviewFile(ref))) as { cycles?: { sections?: unknown }[] } | null
  return (stored?.cycles ?? []).some((cycle) => Array.isArray(cycle.sections))
}

interface ReviewFollowUp {
  type: 'review'
  ref: PrRef
  after: AfterReview | null
}

const isReviewFollowUp = (value: unknown): value is ReviewFollowUp => {
  const followUp = value as Partial<ReviewFollowUp> | null
  const ref = followUp?.ref
  return (
    typeof followUp === 'object' &&
    followUp !== null &&
    followUp.type === 'review' &&
    typeof ref === 'object' &&
    ref !== null &&
    typeof ref.owner === 'string' &&
    typeof ref.repo === 'string' &&
    typeof ref.number === 'number' &&
    (followUp.after === null || isAfterReview(followUp.after))
  )
}

const afterReview =
  ({ ref, after }: ReviewFollowUp): OnFinish =>
  (status, result, finished) => {
    const key = keyOf(ref)
    const ended = currentRun(key)
    if (status !== 'done') return void closeFailedReview(reviewFile(ref), finished, result, serialized).catch((error: unknown) => console.error(`[pr-review] ${key} a failed review could not be reopened`, error))
    if (ended?.id !== finished.id) return
    afterReviewRun(ended, result, after, {
      reviewFile: reviewFile(ref),
      label: formatPrRef(ref),
      repo: `${ref.owner}/${ref.repo}`,
      number: ref.number,
      serialized,
      isBusy: () => currentRun(key)?.status === 'running',
      startRun: (request, mode) => startOrderRun(ref, request, mode),
      loadPr: async () => {
        const loaded = await loadPr(ref)
        return { title: loaded.pr.title, state: loaded.pr.state, baseRef: loaded.pr.baseRef, headRef: loaded.pr.headRef, headSha: loaded.pr.headSha, files: loaded.files, viewed: loaded.viewed }
      },
      readSkill: async (typesFirst) => ({ text: await readSkill(), typesFirst: typesFirst ? await typesFirstText() : null }),
      syncSkill: (text) => syncSkill(SKILL_NAME, text, hostOfPr(ref)),
      recordOrder: upsertOrderEntry,
    })
      .then((outcome) => console.log(`[pr-review] ${key} after review: ${outcome}`))
      .catch((error: unknown) => console.error(`[pr-review] ${key} after review failed`, error))
  }

const startReviewRun = (ref: PrRef, request: RunRequest, after: AfterReview | null) => {
  const followUp: ReviewFollowUp = { type: 'review', ref, after }
  return startRun(keyOf(ref), { ...request, host: hostOfPr(ref) }, afterReview(followUp), followUp)
}

const retryHeldReviews = async () => {
  for (const ref of await heldReviewRefs()) {
    const outcome = await retryHeldReview({
      reviewFile: reviewFile(ref),
      label: formatPrRef(ref),
      isBusy: () => currentRun(keyOf(ref))?.status === 'running',
      serialized,
      worktreeState: (worktree) => worktreeState(worktree, hostOfPr(ref)),
      loadPr: async () => (await loadPr(ref)).pr,
      readRules: readReplyRules,
      startReview: (request, after) => startReviewRun(ref, request, after),
      note: noteHeld(ref),
      now: () => new Date().toISOString(),
    }).catch((error: unknown) => `failed: ${error instanceof Error ? error.message : String(error)}`)
    console.log(`[pr-review] ${keyOf(ref)} held review: ${outcome}`)
  }
}
registerTimer({ name: 'held-reviews', label: 'Reviews that wait for a branch or for Claude', everyMs: HELD_CHECK_MS, safety: 'outward', run: retryHeldReviews })

interface OrderFollowUp {
  type: 'order'
  ref: PrRef
  mode: OrderMode
}

const isOrderFollowUp = (value: unknown): value is OrderFollowUp => {
  const followUp = value as Partial<OrderFollowUp> | null
  const ref = followUp?.ref
  return (
    typeof followUp === 'object' &&
    followUp !== null &&
    followUp.type === 'order' &&
    (followUp.mode === null || followUp.mode === 'place' || followUp.mode === 'repair') &&
    typeof ref === 'object' &&
    ref !== null &&
    typeof ref.owner === 'string' &&
    typeof ref.repo === 'string' &&
    typeof ref.number === 'number'
  )
}

const showPrepared = (ref: PrRef) => {
  if (saysPreparing(hubNow()?.projects ?? [], { repo: `${ref.owner}/${ref.repo}`, number: ref.number })) void loadHub(true).catch((error: unknown) => console.error(`[pr-review] the projects could not be read after the review of ${keyOf(ref)} was prepared`, error))
}

const afterOrder =
  ({ ref, mode }: OrderFollowUp): OnFinish =>
  (status, result, finished) => {
    const key = keyOf(ref)
    if (status !== 'done') return showPrepared(ref)
    afterOrderRun(finished, result, mode, {
      reviewFile: reviewFile(ref),
      label: formatPrRef(ref),
      serialized,
      isBusy: () => currentRun(key)?.status === 'running',
      startRepair: (request) => startOrderRun(ref, request, 'repair'),
      loadPr: async () => {
        const loaded = await loadPr(ref)
        return { state: loaded.pr.state, headSha: loaded.pr.headSha, files: loaded.files, viewed: loaded.viewed }
      },
      orderEntry: async (id) => (await readOrderLog()).find((entry) => entry.id === id) ?? null,
      recordOrder: upsertOrderEntry,
      note: (text, cycle) => events.note({ type: 'order.applied', by: 'app', pr: key, where: 'app', text: `${text} of #${ref.number}`, undo: { kind: 'order', data: { ref: formatPrRef(ref), cycle: String(cycle) } } }),
    })
      .then((outcome) => {
        console.log(`[pr-review] ${key} after order: ${outcome}`)
        return judgeSteps(ref)
      })
      .catch((error: unknown) => console.error(`[pr-review] ${key} after order failed, the page applies it when the PR is opened`, error))
      .finally(() => showPrepared(ref))
  }

const startOrderRun = (ref: PrRef, request: RunRequest, mode: OrderMode) => {
  const followUp: OrderFollowUp = { type: 'order', ref, mode }
  const run = startRun(keyOf(ref), { ...request, host: hostOfPr(ref) }, afterOrder(followUp), followUp)
  void keepSentRules(request.prompt)
    .then((rules) => (rules ? upsertOrderEntry({ id: run.id, rules }) : null))
    .catch((error: unknown) => console.error('[pr-review] the rules sent with an order were not kept', error))
  return run
}

events.onUndo('order', async ({ ref: name, cycle }) => {
  const ref = parsePrRef(name, DEFAULT_REPO)
  if (!ref) throw new HttpError(400, 'That order names no PR')
  if (currentRun(keyOf(ref))?.status === 'running') throw new HttpError(409, 'Claude is working on this PR. Undo it when Claude is done.')
  return serialized(reviewFile(ref), async () => {
    const before = { ...emptyReview(), ...((await readJson(reviewFile(ref))) as Partial<ReviewState> | null) }
    const next = withOrderUndone(before, Number(cycle))
    if (typeof next === 'string') throw new HttpError(409, next)
    await writeJson(reviewFile(ref), { ...next, revision: (before.revision ?? 0) + 1 })
    return `Put back the order of #${ref.number} from before`
  })
})

const placeFor = (ref: PrRef) =>
  placeNewLines({
    reviewFile: reviewFile(ref),
    label: formatPrRef(ref),
    isBusy: () => currentRun(keyOf(ref))?.status === 'running',
    serialized,
    loadPr: async () => {
      const loaded = await loadPr(ref)
      return { ...loaded.pr, files: loaded.files, viewed: loaded.viewed }
    },
    readSkill: async (typesFirst) => ({ text: await readSkill(), typesFirst: typesFirst ? await typesFirstText() : null }),
    lastTypesFirst: async () => (await readOrderLog()).findLast((entry) => entry.pr === formatPrRef(ref))?.typesFirst === true,
    startRun: (request) => startOrderRun(ref, request, 'place'),
    recordOrder: upsertOrderEntry,
  })

const prepareFor = (ref: PrRef, sha: string, stackedBranches: string[]) =>
  prepareReview(sha, {
    reviewFile: reviewFile(ref),
    label: formatPrRef(ref),
    isBusy: () => currentRun(keyOf(ref))?.status === 'running',
    serialized,
    loadPr: async () => {
      const loaded = await loadPr(ref)
      return { ...loaded.pr, files: loaded.files, viewed: loaded.viewed }
    },
    orderedShas: async () => (await readOrderLog()).flatMap((entry) => (entry.pr === formatPrRef(ref) && typeof entry.headSha === 'string' ? [entry.headSha] : [])),
    pick: async (branch) => pickSession(await listTargets(`${ref.owner}/${ref.repo}`, branch, hostOfPr(ref))),
    startSession: async (branch) => (await startPrSession(ref, { branch }, sessionDeps(forkPrFromLead))).target,
    pinMachine: () => pinPrMachine(ref),
    typesFirst: async () => (await loadSettings()).values.typesFirst,
    readSkill: async (typesFirst) => ({ text: await readSkill(), typesFirst: typesFirst ? await typesFirstText() : null }),
    stackedBranches: async () => stackedBranches,
    startRun: (request) => startOrderRun(ref, request, null),
    recordOrder: upsertOrderEntry,
  })
prepareWith({ prepare: prepareFor, gates: preReviewFacts })
previewsAfter(preReviewFacts)

// Commits that land while the page is closed. The hub already knows every head, so this asks GitHub nothing by itself.
const FIRST_WAIT_S = 30 * 60
const landed = () =>
  placeLandedCommits({
    file: path.join(DATA_DIR, 'placed-heads.json'),
    isStopped: isPaused,
    openPrs: async () => {
      const { projects } = await loadHub(false)
      if (projects.some((project) => project.error) && process.uptime() < FIRST_WAIT_S) return null
      return projects.flatMap((project) => project.prs.filter((pr) => pr.state === 'open').map((pr) => ({ key: `${pr.repo}#${pr.number}`, project: project.ticket, headSha: pr.headSha, status: pr.status })))
    },
    hasNewLines: async ({ key, headSha }) => {
      const ref = parsePrRef(key, DEFAULT_REPO)
      return ref !== null && mayPlace({ ...emptyReview(), ...((await readJson(reviewFile(ref))) as Partial<ReviewState> | null) }, headSha).place
    },
    running: () => runningKeys('order').length,
    place: ({ key }) => placeFor(parsePrRef(key, DEFAULT_REPO) as PrRef),
    started: ({ key, project }) => noteRun({ project, action: 'watch', key: `place:${key}`, run: key.toLowerCase(), text: `Claude places the new lines of ${key.slice(key.indexOf('#'))}` }),
  })
registerTimer({ name: 'place-new-lines', label: 'New commits on PRs you are reading', everyMs: 3 * 60_000, safety: 'outward', run: landed })

readPrWith(async (ref) => {
  const { pr, files, viewed } = await loadPr(ref)
  return { headSha: pr.headSha, files, viewed }
})

const resumedRuns = resumeKeptRuns((_key, _run, followUp) =>
  isReviewFollowUp(followUp) ? afterReview(followUp) : isOrderFollowUp(followUp) ? afterOrder(followUp) : isUpdateFollowUp(followUp) ? afterUpdate(followUp) : isMergeFixFollowUp(followUp) ? afterMergeFix(followUp) : isPreviewConflictFollowUp(followUp) ? afterConflictFix(followUp) : isExplainFollowUp(followUp) ? afterExplain(followUp) : isOrchestratorFollowUp(followUp) ? afterOrchestrator(followUp) : isRolloutFollowUp(followUp) ? afterRollout(followUp) : isHandoffFollowUp(followUp) ? afterHandoff(followUp) : isJobFollowUp(followUp) ? afterJob(followUp) : isWorkFollowUp(followUp) ? afterWork(followUp) : isAlertsFollowUp(followUp) ? afterAlerts(followUp) : isWaitFollowUp(followUp) ? afterWaits(followUp) : isBtwFollowUp(followUp) ? afterBtw(followUp) : isPreReviewFollowUp(followUp) ? afterPreReviewRun(followUp) : isRuleFollowUp(followUp) ? afterRule(followUp) : undefined,
)
if (resumedRuns.length > 0) console.log(`[pr-review] following again after a restart: ${resumedRuns.join(', ')}`)

const QUEUE_CHECK_MS = 20_000

const freshRestackPrompt = async (ref: PrRef): Promise<{ prompt: string } | { skipped: string }> => {
  const repo = `${ref.owner}/${ref.repo}`
  const project = (await loadHub(true)).projects.find((candidate) => candidate.prs.some((pr) => pr.repo === repo && pr.number === ref.number))
  const steps = project ? planOfProject(project) : []
  const root = steps[0]?.onto
  if (!root) return { skipped: 'Nothing was left to update when Claude finished: every PR already has the newest version of the PR below it.' }
  if (!sessionRefs(steps).some((name) => name.toLowerCase() === keyOf(ref))) return { skipped: `The stack to update no longer includes #${ref.number}. Press Update the stack again.` }
  return { prompt: restackPrompt(repo, steps) }
}

const startQueued = async (key: string) => {
  const entry = queuedRun(key)
  if (!entry || entry.skipped) return
  const step = nextQueueStep(entry, currentRun(key))
  if (step.action === 'wait') return
  const ref = parsePrRef(entry.ref, DEFAULT_REPO)
  const outcome = step.action === 'skip' || !ref ? { skipped: step.action === 'skip' ? step.reason : 'The update that waited names no PR.' } : await freshRestackPrompt(ref)
  if (currentRun(key)?.status === 'running' || queuedRun(key) !== entry) return
  if ('skipped' in outcome) putQueued(key, { ...entry, skipped: outcome.skipped })
  else {
    dropQueued(key)
    const followUp = ref ? updateFollowUp(ref) : undefined
    startRun(key, { ...entry.request, prompt: outcome.prompt, host: ref ? hostOfPr(ref) : entry.request.host }, followUp && afterUpdate(followUp), followUp)
    console.log(`[pr-review] started the queued ${entry.request.kind} of ${entry.ref}`)
  }
  broadcastQueued(key)
}

let checkingQueue = false
const startQueuedRuns = async () => {
  if (checkingQueue) return
  checkingQueue = true
  try {
    for (const key of queuedKeys()) await startQueued(key).catch((error: unknown) => console.error('[pr-review] queued run', key, error))
  } finally {
    checkingQueue = false
  }
}
registerTimer({ name: 'queued-runs', label: 'Messages that wait for Claude', everyMs: QUEUE_CHECK_MS, safety: 'outward', run: startQueuedRuns })

const route = async (req: IncomingMessage): Promise<unknown> => {
  const url = new URL(req.url ?? '/', 'http://localhost')
  if (url.pathname === '/pr' && req.method === 'GET') return keptPr(requireRef(url), url.searchParams.get('kept') === '1')
  if (url.pathname === '/conversation' && req.method === 'GET') return keptConversation(requireRef(url), url.searchParams.get('kept') === '1')
  if (url.pathname === '/file' && req.method === 'GET') {
    return loadFileSource(requireRef(url), url.searchParams.get('path') ?? '', url.searchParams.get('sha') ?? '')
  }
  if (url.pathname === '/timers' && req.method === 'GET') return { timers: timerStates(), missed: missedTimers(timerStates(), Date.now()) }
  if (url.pathname === '/stream/connections' && req.method === 'GET') return { open: connections() }
  if (url.pathname === '/items' || url.pathname === '/item') return itemsRoute(req.method ?? 'GET', url)
  if (url.pathname === '/notifications' && req.method === 'GET') return notifications(url.searchParams)
  if (url.pathname.startsWith('/inbox')) return inboxRoute(req.method ?? 'GET', url, () => requireJson(req))
  if (url.pathname === '/attached-prs' && req.method === 'POST') return attachPr(await requireJson(req))
  if (url.pathname === '/item/close' && req.method === 'GET') return remote(loadClose(url))
  if (url.pathname === '/item/close' && req.method === 'POST') return remote(closeItem(await requireJson(req)))
  if (url.pathname === '/item/hand-over' && req.method === 'GET') return remote(loadHandOver(url))
  if (url.pathname === '/item/hand-over' && req.method === 'POST') return remote(handOver(await requireJson(req)))
  if (url.pathname === '/item/release' && req.method === 'GET') return remote(loadRelease(url))
  if (url.pathname === '/item/release' && req.method === 'POST') return remote(startRelease(await requireJson(req)))
  if (url.pathname === '/item/release/run' && req.method === 'GET') return releaseRun(url)
  if (url.pathname === '/item/release/last' && req.method === 'GET') return lastRelease(url)
  if (url.pathname === '/production-key' && req.method === 'GET') return productionKey()
  if (url.pathname === '/production-key' && req.method === 'PUT') return saveProductionKey(await requireJson(req))
  if (url.pathname === '/item/to-idea' && req.method === 'POST') return remote(turnIntoIdea(await requireJson(req)))
  if (url.pathname === '/item/build' && req.method === 'POST') return remote(buildSlices(await requireJson(req)))
  if (url.pathname === '/item/start-session' && req.method === 'POST') return remote(startWaitingNow(await requireJson(req)))
  if (url.pathname === '/item/plan-review' && req.method === 'POST') return remote(changePlanReview(await requireJson(req)))
  if (url.pathname === '/reopened/answer' && req.method === 'POST') return remote(answerReopen(await requireJson(req)))
  if (url.pathname === '/item/mark' && req.method === 'POST') return markItem(await requireJson(req))
  if (url.pathname === '/costs') return costsRoute(req.method ?? 'GET')
  if (url.pathname === '/events/measures') return withReviewNumbers(await eventsRoute(req.method ?? 'GET', url, () => requireJson(req)))
  if (url.pathname === '/review-numbers') return reviewNumbersRoute(req.method ?? 'GET')
  if (url.pathname.startsWith('/events')) return eventsRoute(req.method ?? 'GET', url, () => requireJson(req))
  if (url.pathname.startsWith('/settings')) return settingsRoute(req.method ?? 'GET', url, () => requireJson(req))
  if (url.pathname === '/sign-in' || url.pathname.startsWith('/sign-in/')) return signInRoute(req.method ?? 'GET', url, () => requireJson(req))
  if (url.pathname === '/own-secret' && req.method === 'POST') return saveOwnSecret(await requireJson(req))
  if (url.pathname === '/setup' || url.pathname.startsWith('/setup/')) return setupRoute(req.method ?? 'GET', url, () => requireJson(req))
  if (url.pathname === '/deploy' || url.pathname.startsWith('/deploy/')) return deployRoute(req.method ?? 'GET', url, () => requireJson(req))
  if (/^\/(autopilot|proposals|send-queue)\b/.test(url.pathname)) return autopilotRoute(req.method ?? 'GET', url, () => requireJson(req))
  if (url.pathname.startsWith('/activity')) return activityRoute(req.method ?? 'GET', url, () => requireJson(req))
  if (url.pathname === '/session/continue' && req.method === 'POST') return remote(continueHere(await requireJson(req)))
  if (url.pathname === '/terminal' || url.pathname.startsWith('/terminal/')) return remote(terminalRoute(req.method ?? 'GET', url, () => requireJson(req)))
  if (url.pathname.startsWith('/sandbox')) return sandboxRoute(req.method ?? 'GET', url)
  if (url.pathname === '/fold-audit') return foldAuditRoute(req.method ?? 'GET', url, () => requireJson(req))
  if (url.pathname === '/rule-proposals') return ruleProposalsRoute(req.method ?? 'GET', url, () => requireJson(req))
  if (url.pathname.startsWith('/preview-test')) return previewTestRoute(req.method ?? 'GET', url, () => requireJson(req), requireRef)
  if (url.pathname.startsWith('/pre-review')) return preReviewRoute(req.method ?? 'GET', url, () => requireJson(req), requireRef)
  if (url.pathname.startsWith('/review-steps')) return reviewStepsRoute(req.method ?? 'GET', url, () => requireJson(req), requireRef)
  if (url.pathname === '/order-log' && req.method === 'GET') return { entries: await readOrderLog() }
  if (url.pathname === '/order-log' && req.method === 'PUT') return upsertOrderEntry(await requireJson(req))
  if (url.pathname === '/skill' && req.method === 'GET') return { text: await readSkill(), typesFirst: await typesFirstText(), reply: await readReplyRules() }
  if (url.pathname === '/order-rules/try') return orderTryRoute(req.method ?? 'GET', () => requireJson(req))
  if (url.pathname === '/order-rules' || url.pathname.startsWith('/order-rules/')) return orderRulesRoute(req.method ?? 'GET', url, () => requireJson(req))
  if (url.pathname === '/merge-queue' && req.method === 'GET') return listMergeQueue()
  if (url.pathname === '/merge-queue' && req.method === 'POST') {
    await requireJson(req)
    return remote(queueMerge(requireRef(url)))
  }
  if (url.pathname === '/merge-queue' && req.method === 'DELETE') return cancelMerge(requireRef(url))
  if (url.pathname === '/merge-queue/retry' && req.method === 'POST') return retryMerge(requireRef(url), await requireJson(req))
  if (url.pathname === '/merge-queue/commit-past-hook' && req.method === 'POST') return commitMergePastHook(requireRef(url), await requireJson(req))
  if (url.pathname === '/pr/close' && req.method === 'POST') {
    await requireJson(req)
    return remote(closePr(requireRef(url)))
  }
  if (url.pathname === '/skip-review' && req.method === 'GET') return publicSkipReview()
  if (url.pathname === '/skip-review' && req.method === 'PUT') return saveSkipReview(await requireJson(req))
  if (url.pathname === '/skip-review/apply' && req.method === 'POST') {
    await requireJson(req)
    return markBuildersApplied(keyOf(requireRef(url)))
  }
  if (url.pathname === '/runs/active' && req.method === 'GET') return { runs: activeRuns() }
  if (url.pathname === '/runs/ordering' && req.method === 'GET') return { keys: runningKeys('order') }
  if (url.pathname === '/vm/status' && req.method === 'GET') return vmStatus(url.searchParams.get('fresh') === '1')
  if (url.pathname === '/version' && req.method === 'GET') return { build: runningBuild() }
  if (url.pathname === '/https-address' && req.method === 'GET') return secureAddress()
  if (url.pathname === '/https-address' && req.method === 'PUT') return saveSecureAddress(await requireJson(req))
  if (url.pathname === '/local-state' && req.method === 'GET') return (await readJson(LOCAL_STATE)) ?? { entries: {} }
  if (url.pathname === '/local-state' && req.method === 'PUT') {
    const entries = (await requireJson(req)).entries
    if (typeof entries !== 'object' || entries === null || Object.values(entries).some((value) => typeof value !== 'string')) throw new HttpError(400, 'entries must map names to text')
    await writeJson(LOCAL_STATE, { savedAt: new Date().toISOString(), entries })
    return { saved: Object.keys(entries).length }
  }
  if (url.pathname === '/automation' && req.method === 'GET') return loadAutomation(requireTicket(url.searchParams.get('ticket')))
  if (url.pathname === '/automation/settings' && req.method === 'PUT') return saveAutomationSettings(requireTicket(url.searchParams.get('ticket')), await requireJson(req))
  if (url.pathname === '/automation/hold' && req.method === 'PUT') return saveHold(requireTicket(url.searchParams.get('ticket')), await requireJson(req))
  if (url.pathname === '/automation/poll' && req.method === 'POST') {
    await requireJson(req)
    return remote(pollNow(requireTicket(url.searchParams.get('ticket'))))
  }
  if (url.pathname === '/automation/improvements' && req.method === 'GET') return listImprovements(requireTicket(url.searchParams.get('ticket')))
  if (url.pathname === '/automation/improvements' && req.method === 'PUT') return changeImprovement(requireTicket(url.searchParams.get('ticket')), await requireJson(req))
  if (url.pathname === '/automation/rollouts' && req.method === 'POST') {
    const ticket = requireTicket(url.searchParams.get('ticket'))
    const body = await requireJson(req)
    const ids = Array.isArray(body.ids) ? body.ids.filter((id): id is string => typeof id === 'string') : []
    if (body.action === 'recheck') await recheckRollouts(ticket, ids)
    else if (body.action === 'hide') await hideRollouts(ticket, ids)
    else throw new HttpError(400, 'Unknown action')
    return loadAutomation(ticket)
  }
  if (url.pathname === '/automation/notices' && req.method === 'GET') return { notices: [...(await automationNotices()).notices, ...(await jobNotices())] }
  if (url.pathname === '/automation/dismiss' && req.method === 'POST') {
    const body = await requireJson(req)
    if (typeof body.id === 'string' && body.id.startsWith('job:')) await markJobSeen(body.id.slice('job:'.length))
    else await dismissNotice(body)
    return { notices: [...(await automationNotices()).notices, ...(await jobNotices())] }
  }
  if (url.pathname === '/automation/bug' && req.method === 'GET') return remote(loadBugDetail(url.searchParams.get('id') ?? '').then((bug) => ({ bug })))
  if (url.pathname === '/automation/people' && req.method === 'GET') return remote(linearPeople().then((people) => ({ people: people ?? [] })))
  if (url.pathname === '/automation/slack-channels' && req.method === 'GET') return slackChannels()
  if (url.pathname === '/automation/slack-channels' && req.method === 'POST') return remote(loadSlackChannels(url.searchParams.has('ticket') ? requireTicket(url.searchParams.get('ticket')) : null))
  if (url.pathname === '/agents/counts' && req.method === 'GET') return { counts: (await listAgents()).counts, devtests: await devtestStates() }
  if (url.pathname === '/agents/seen' && req.method === 'POST') {
    const body = await requireJson(req)
    await markJobSeen(typeof body.id === 'string' ? body.id : '')
    return { ok: true }
  }
  if (url.pathname === '/agents/retry' && req.method === 'POST') return remote(retryAgent(await requireJson(req)))
  if (url.pathname.startsWith('/e2e/')) return remote(e2eRoute(url, req.method ?? 'GET', () => requireJson(req)))
  if (url.pathname === '/jobs' && req.method === 'GET') return listJobs(requireTicket(url.searchParams.get('ticket')))
  if (url.pathname === '/jobs' && req.method === 'POST') return remote(requestJob(requireTicket(url.searchParams.get('ticket')), await requireJson(req), true))
  if (url.pathname === '/jobs/rewrite' && req.method === 'POST') return remote(rewriteReport(await requireJson(req)))
  if (url.pathname === '/decisions' && req.method === 'GET') return loadDecisionLog(url.searchParams.has('ticket') ? requireTicket(url.searchParams.get('ticket')) : null, url.searchParams.get('work'))
  if (url.pathname === '/devtest-questions' && req.method === 'GET') return loadDevtestQuestions(requireTicket(url.searchParams.get('ticket')))
  if (url.pathname === '/devtest-questions' && req.method === 'POST') return remote(markDevtestQuestions(requireTicket(url.searchParams.get('ticket')), await requireJson(req)))
  if (url.pathname === '/jobs/dismiss-bug' && req.method === 'POST') return dismissBug(requireTicket(url.searchParams.get('ticket')), await requireJson(req))
  if (url.pathname === '/jobs/stop' && req.method === 'POST') return stopJob(requireTicket(url.searchParams.get('ticket')), await requireJson(req))
  if (url.pathname === '/orchestrator' && req.method === 'GET') return loadOrchestrator(requireTicket(url.searchParams.get('ticket')))
  if (url.pathname === '/orchestrator/run' && req.method === 'POST') return remote(runOrchestrator(requireTicket(url.searchParams.get('ticket')), await requireJson(req)))
  if (url.pathname === '/orchestrator/from-pr' && req.method === 'GET') return listFromPr(requireTicket(url.searchParams.get('ticket')))
  if (url.pathname === '/orchestrator/from-pr' && req.method === 'POST') return remote(sendFromPr(requireTicket(url.searchParams.get('ticket')), await requireJson(req)))
  if (url.pathname === '/orchestrator/handoff' && req.method === 'POST') return remote(sendOrchestratorHandoff(requireTicket(url.searchParams.get('ticket')), await requireJson(req)))
  if (url.pathname === '/ticket/move' && req.method === 'POST') return remote(moveProjectTicket(requireTicket(url.searchParams.get('ticket')), await requireJson(req)))
  if (url.pathname === '/orchestrator/action' && req.method === 'POST') return remote(orchestratorAction(requireTicket(url.searchParams.get('ticket')), await requireJson(req)))
  if (url.pathname === '/orchestrator/relay' && req.method === 'POST') return remote(relayOrchestratorAnswer(requireTicket(url.searchParams.get('ticket')), await requireJson(req)))
  if (url.pathname === '/orchestrator/question' && req.method === 'POST') return remote(answerQuestion(requireTicket(url.searchParams.get('ticket')), await requireJson(req)))
  if (url.pathname === '/orchestrator/stop' && req.method === 'POST') {
    await requireJson(req)
    return stopOrchestrator(requireTicket(url.searchParams.get('ticket')))
  }
  if (url.pathname === '/orchestrator/reset' && req.method === 'POST') {
    await requireJson(req)
    return resetOrchestrator(requireTicket(url.searchParams.get('ticket')))
  }
  if (url.pathname === '/updates' || url.pathname === '/updates/resolve') return updatesRoute(req.method ?? 'GET', url)
  if (url.pathname === '/machines/team-skills') return teamSkillsRoute(req.method ?? 'GET', () => requireJson(req))
  if (url.pathname === '/machines/move') return movesRoute(req.method ?? 'GET', url, () => requireJson(req))
  if (url.pathname === '/machines' && req.method === 'GET') return listMachines(parsePrRef(url.searchParams.get('ref') ?? '', DEFAULT_REPO))
  if (url.pathname === '/machines' && req.method === 'POST') return addMachine(await requireJson(req)).then(withVpnCheck)
  if (url.pathname === '/machines' && req.method === 'DELETE') return removeMachine(url.searchParams.get('id'))
  if (url.pathname === '/machines/load' && req.method === 'GET') return machineLoads(DEFAULT_REPO, url.searchParams.get('fresh') === '1')
  if (url.pathname === '/machines/status' && req.method === 'GET') return machineStatuses(url.searchParams.get('fresh') === '1')
  if (url.pathname === '/machines/pr' && req.method === 'PUT') return setPrMachine(requireRef(url), await requireJson(req))
  if (url.pathname === '/machines/project' && req.method === 'PUT') return setProjectMachine(await requireJson(req))
  if (url.pathname === '/machines/settings' && req.method === 'PUT') return setMachineSettings(await requireJson(req)).then(withVpnCheck)
  if (url.pathname === '/machines/repo-folder' && req.method === 'PUT') return setRepoFolder(await requireJson(req))
  if (url.pathname === '/machines/bug-skills' && req.method === 'POST') return addBugSkills(await requireJson(req))
  if (url.pathname === '/machines/investigations' && req.method === 'PUT') return setInvestigationMachine(await requireJson(req))
  if (url.pathname === '/hub' && req.method === 'GET') return remote(url.searchParams.get('fresh') === '1' ? loadHub(true) : shownHub())
  if (url.pathname === '/stack/restack' && req.method === 'POST') return remote(startStackUpdate(String((await requireJson(req)).ticket ?? '')))
  if (url.pathname === '/hub/projects' && req.method === 'POST') return addProject((await requireJson(req)).ticket)
  if (url.pathname === '/hub/projects/order' && req.method === 'PUT') return orderProjects((await requireJson(req)).order)
  if (url.pathname === '/open-prs' && req.method === 'GET') return loadOpenPrs()
  if (url.pathname === '/desk' && req.method === 'GET') return loadDesk()
  if (url.pathname === '/desk/mark' && req.method === 'POST') return markDesk(await requireJson(req))
  if (url.pathname === '/priorities' && req.method === 'GET') return loadPriorities()
  if (url.pathname === '/favorites' && req.method === 'GET') return loadFavorites()
  if (url.pathname === '/pinned-prs' && req.method === 'GET') return loadPinnedPrs()
  if (url.pathname === '/favorites' && req.method === 'PUT') return saveFavorites(await requireJson(req))
  if (url.pathname === '/videos' && req.method === 'GET') return readyVideo(url.searchParams.get('flow') ?? '')
  if (url.pathname === '/owner' && req.method === 'GET') return loadOwner()
  if (url.pathname === '/names' && req.method === 'GET') return loadNames()
  if (url.pathname === '/names' && req.method === 'PUT') return saveNames(await requireJson(req))
  if (url.pathname === '/hub/projects' && req.method === 'DELETE') return removeProject(url.searchParams.get('ticket'))
  if (url.pathname === '/explain' && req.method === 'GET') return loadExplain(requireRef(url), kindOf(url))
  if (url.pathname === '/explain/plugin' && req.method === 'GET') return remote(loadEvidencePlugin(requireRef(url)))
  if (url.pathname === '/explain/run' && req.method === 'POST') return runExplain(requireRef(url), kindOf(url), await requireJson(req))
  if (url.pathname === '/explain/stop' && req.method === 'POST') {
    await requireJson(req)
    return stopExplain(requireRef(url), kindOf(url))
  }
  if (url.pathname === '/work' && req.method === 'GET') return listWork(url.searchParams.get('all') === '1')
  if (url.pathname === '/work' && req.method === 'POST') return remote(createWork(await requireJson(req)))
  if (url.pathname === '/work/item' && req.method === 'GET') return loadWork(url.searchParams.get('id') ?? '')
  if (url.pathname === '/work/item' && req.method === 'PUT') return updateWork(url.searchParams.get('id') ?? '', await requireJson(req))
  if (url.pathname === '/work/place' && req.method === 'POST') return remote(placeWork(url.searchParams.get('id') ?? '', await requireJson(req)))
  if (url.pathname === '/track-pr' && req.method === 'GET') return remote(trackView(requireRef(url), (await prGithub.pr(keyOfPr(requireRef(url)), true)).value.pr, url.searchParams.get('ticket'), url.searchParams.get('full') === '1'))
  if (url.pathname === '/track-pr' && req.method === 'POST') return trackPr(requireRef(url), (await prGithub.pr(keyOfPr(requireRef(url)), false)).value.pr, await requireJson(req))
  if (url.pathname === '/work/promote' && req.method === 'POST') {
    const body = await requireJson(req)
    const work = await promoteTask(url.searchParams.get('id') ?? '', body.ticket)
    if (work.ticket) {
      await addProject(work.ticket)
      // The project goes on where its task ran, unless it already has a machine of its own.
      if (work.machine) await setProjectMachine({ ticket: work.ticket, machine: work.machine }).catch((error: unknown) => {
        if (!(error instanceof HttpError && error.status === 409)) throw error
      })
    }
    return work
  }
  if (url.pathname === '/work/file' && req.method === 'POST') return addWorkFile(url.searchParams.get('id') ?? '', await requireJson(req))
  if (url.pathname === '/work/unqueue' && req.method === 'POST') return unqueueMessage(url.searchParams.get('id') ?? '', await requireJson(req))
  if (url.pathname === '/btw' && req.method === 'GET') return listBtw(Object.fromEntries(url.searchParams))
  if (url.pathname === '/btw' && req.method === 'POST') return remote(askBtw(await requireJson(req)))
  if (url.pathname === '/btw/stop' && req.method === 'POST') return stopBtw(await requireJson(req))
  if (url.pathname === '/work/fresh-lead' && req.method === 'POST') {
    await requireJson(req)
    return remote(startFreshLead(url.searchParams.get('id') ?? ''))
  }
  if (url.pathname === '/work/step' && req.method === 'POST') return remote(runStep(url.searchParams.get('id') ?? '', { ...(await requireJson(req)), auto: false }))
  if (url.pathname === '/work/run-as-you' && req.method === 'POST') return remote(runTaskCommand(url.searchParams.get('id') ?? ''))
  if (url.pathname === '/work/stop' && req.method === 'POST') {
    const body = await requireJson(req)
    return stopWork(url.searchParams.get('id') ?? '', body.team === true)
  }
  if (url.pathname === '/work/spec' && req.method === 'GET') return remote(loadWorkSpec(url.searchParams.get('id') ?? ''))
  if (url.pathname === '/work/agents' && req.method === 'GET') return remote(loadAgents(url.searchParams.get('id') ?? ''))
  if (url.pathname === '/work/alerts' && req.method === 'GET') return loadAlerts()
  if (url.pathname === '/work/alerts' && req.method === 'POST') {
    await requireJson(req)
    return remote(refreshAlerts())
  }
  if (url.pathname === '/work/investigate' && req.method === 'POST') return remote(investigateAlert(await requireJson(req)))
  if (url.pathname === '/work/tickets' && req.method === 'GET') return ticketsForMe(url.searchParams.get('fresh') === '1')
  if (url.pathname === '/future-ideas' && req.method === 'GET') return loadFutureIdeas()
  if (url.pathname === '/future-ideas' && req.method === 'PUT') return changeFutureIdeas(await requireJson(req))
  if (url.pathname === '/improve' && req.method === 'GET') return loadImprove()
  if (url.pathname === '/improve/run' && req.method === 'POST') return remote(runImprove(await requireJson(req)))
  if (url.pathname === '/improve/stop' && req.method === 'POST') {
    await requireJson(req)
    return stopImprove()
  }
  if (url.pathname === '/improve/notes' && req.method === 'POST') return markImproveNotes(await requireJson(req))
  if (url.pathname === '/improve/reset' && req.method === 'POST') {
    await requireJson(req)
    return resetImprove()
  }
  if (url.pathname === '/typeindex' && req.method === 'POST') {
    const body = await requireJson(req)
    const ref = parsePrRef(String(body.ref ?? ''), DEFAULT_REPO)
    return remote(loadTypeIndex(body, ref ? hostOfPr(ref) : undefined))
  }
  if (url.pathname === '/waits' && req.method === 'GET') return listWaits()
  if (url.pathname === '/waits' && req.method === 'PUT') return startWaiting(await requireJson(req))
  if (url.pathname === '/waits/stop' && req.method === 'POST') return endWait(await requireJson(req))
  if (url.pathname === '/waits/again' && req.method === 'POST') return keepWaiting(await requireJson(req))
  if (url.pathname === '/waits/ping' && req.method === 'POST') return sendPing(await requireJson(req))
  if (url.pathname === '/waits/check' && req.method === 'POST') return checkWaits().then(() => listWaits())
  if (url.pathname === '/qa-creators' && req.method === 'GET') return qaSettings()
  if (url.pathname === '/qa-creators' && req.method === 'PUT') return saveQaCreators(await requireJson(req))
  if (url.pathname === '/config' && req.method === 'GET') return publicConfig()
  if (url.pathname === '/config' && req.method === 'PUT') return saveLinearKey((await requireJson(req)).linearApiKey)
  if (url.pathname === '/fingerprint' && req.method === 'GET') {
    const ref = requireRef(url)
    return remote(currentFingerprint(`${ref.owner}/${ref.repo}`, ref.number))
  }
  if (url.pathname === '/feedback-report' && req.method === 'POST') {
    await requireJson(req)
    return writeFeedbackReport(requireRef(url))
  }
  if (url.pathname === '/review' && req.method === 'GET') return { review: await readJson(reviewFile(requireRef(url))) }
  if (url.pathname === '/review/place' && req.method === 'POST') {
    await requireJson(req)
    return placeFor(requireRef(url)).then((outcome) => ({ outcome }))
  }
  if (url.pathname === '/review' && req.method === 'PUT') {
    const ref = requireRef(url)
    const file = reviewFile(ref)
    const body = await requireJson(req)
    const sent = Number(url.searchParams.get('revision'))
    return serialized(file, async () => {
      const stored = (await readJson(file)) as { revision?: number; target?: unknown } | null
      const current = stored?.revision ?? 0
      if (sent !== current) throw new HttpError(409, 'The review was changed elsewhere')
      if (body.target && !stored?.target) await pinPrMachine(ref)
      await writeJson(file, { ...body, revision: current + 1 })
      return { revision: current + 1 }
    })
  }
  if (url.pathname === '/vm/worktree-state' && req.method === 'GET') {
    const ref = requireRef(url)
    const worktree = url.searchParams.get('path') ?? ''
    if (!REMOTE_PATH.test(worktree) || worktree.includes('..')) throw new HttpError(400, 'The folder of this PR has a name the app cannot use')
    return remote(worktreeState(worktree, hostOfPr(ref)))
  }
  if (url.pathname === '/vm/targets' && req.method === 'GET') {
    const ref = requireRef(url)
    return remote(listTargets(`${ref.owner}/${ref.repo}`, url.searchParams.get('branch') ?? '', hostOfPr(ref)))
  }
  if (url.pathname === '/vm/worktree' && req.method === 'POST') {
    const ref = requireRef(url)
    const body = await requireJson(req)
    return remote(createWorktree(`${ref.owner}/${ref.repo}`, String(body.branch ?? ''), ref.number, hostOfPr(ref)))
  }
  if (url.pathname === '/pr/session' && req.method === 'GET') return placePrSession(requireRef(url), sessionDeps(forkPrFromLead))
  if (url.pathname === '/pr/session' && req.method === 'POST') return remote(startPrSession(requireRef(url), await requireJson(req), sessionDeps(forkPrFromLead)))
  if (url.pathname === '/pr/fork-lead' && req.method === 'POST') {
    await requireJson(req)
    return remote(forkPrFromLead(requireRef(url)))
  }
  if (url.pathname === '/claude/run' && req.method === 'POST') {
    const ref = requireRef(url)
    const key = keyOf(ref)
    const { queue: queueIfBusy, after: askedAfter, orderMode: askedMode, ...asked } = (await requireJson(req)) as Record<string, unknown>
    if (!browserMayStart(asked.kind)) throw new HttpError(403, 'This page may not start this kind of work')
    const sent = fromBrowser(asked)
    if (!isValidRunRequest(sent)) throw new HttpError(400, 'Invalid Claude run request')
    const project = orchestratorRuleFor(sent.kind) ? await projectOfPr(ref) : null
    const said = withReadyRule(sent.kind, project ? withOrchestratorRule(sent.prompt, project) : sent.prompt)
    const tellsSide = currentRun(key)?.status !== 'running' && /^(review|chat|ask:|reply:)/.test(sent.kind)
    const body: RunRequest = { ...sent, prompt: tellsSide ? await handSideTurns(formatPrRef(ref), said) : said, host: hostOfPr(ref) }
    const end = endOf(hubNow()?.projects.flatMap((entry) => entry.prs).find((pr) => `${pr.repo}#${pr.number}`.toLowerCase() === key)?.state)
    if (end && (body.kind === 'order' || body.kind === 'review')) throw new HttpError(409, `This PR is ${end}: it has no review to order or send any more`)
    if (end) {
      const { target } = ((await readJson(reviewFile(ref))) ?? {}) as Partial<ReviewState>
      if (target && (body.path === target.worktree || body.path.startsWith(`${target.worktree}/`))) await remote(restoreCheckout(`${ref.owner}/${ref.repo}`, ref.number, target.worktree, body.host))
    }
    const busy = currentRun(key)
    if (busy?.status === 'running' && queueIfBusy === true && body.kind === 'restack') {
      putQueued(key, { ref: formatPrRef(ref), request: body, queuedAt: new Date().toISOString(), waitingOnRunId: busy.id, waitingOnKind: busy.kind })
      broadcastQueued(key)
      return { queued: true }
    }
    if (busy?.status === 'running') throw new HttpError(409, 'Claude is already working on this PR')
    if (body.kind === 'restack' && queuedRun(key)) {
      dropQueued(key)
      broadcastQueued(key)
    }
    if (body.kind === 'order') {
      void readSkill()
        .then((text) => syncSkill(SKILL_NAME, text, body.host))
        .catch((error: unknown) => console.error('[pr-review] skill sync failed', error))
    }
    if (body.kind === 'order') {
      return { run: startOrderRun(ref, body, askedMode === 'place' || askedMode === 'repair' ? askedMode : null) }
    }
    if (body.kind === 'restack') {
      const followUp = updateFollowUp(ref)
      return { run: startRun(key, body, afterUpdate(followUp), followUp) }
    }
    if (body.kind !== 'review') return { run: startRun(key, body) }
    return { run: startReviewRun(ref, body, isAfterReview(askedAfter) ? askedAfter : null) }
  }
  if (url.pathname === '/claude/context' && req.method === 'GET') return sessionContext(url.searchParams.get('session') ?? '')
  if (url.pathname === '/claude/transcript' && req.method === 'GET') {
    const cwd = url.searchParams.get('path') ?? ''
    const sessionId = url.searchParams.get('session') ?? ''
    if (!REMOTE_PATH.test(cwd) || cwd.includes('..') || !UUID.test(sessionId)) throw new HttpError(400, 'This conversation does not exist')
    const asked = Number(url.searchParams.get('limit'))
    const limit = Number.isInteger(asked) && asked > 0 ? Math.min(asked, MAX_TRANSCRIPT_ENTRIES) : DEFAULT_TRANSCRIPT_ENTRIES
    const ref = parsePrRef(url.searchParams.get('ref') ?? '', DEFAULT_REPO)
    return remote(readTranscript(cwd, sessionId, limit, ref ? hostOfPr(ref) : undefined))
  }
  if (url.pathname === '/claude/unqueue' && req.method === 'POST') {
    await requireJson(req)
    const key = keyOf(requireRef(url))
    dropQueued(key)
    broadcastQueued(key)
    return { ok: true }
  }
  if (url.pathname === '/claude/resume' && req.method === 'POST') {
    await requireJson(req)
    return remote(readyToResume(requireRef(url)))
  }
  if (url.pathname === '/claude/stop' && req.method === 'POST') {
    await requireJson(req)
    stopRun(keyOf(requireRef(url)))
    return { ok: true }
  }
  if (url.pathname === '/viewed' && req.method === 'PUT') {
    if (!req.headers['content-type']?.startsWith('application/json')) {
      throw new HttpError(415, 'Content-Type must be application/json')
    }
    const body = await readBody(req)
    if (!isViewedWire(body)) throw new HttpError(400, 'Body must map file paths to arrays of line keys')
    await writeViewed(requireRef(url), body)
    return { ok: true }
  }
  throw new HttpError(404, 'Unknown API route')
}

export const apiMiddleware = (req: IncomingMessage, res: ServerResponse) => {
  const url = new URL(req.url ?? '/', 'http://localhost')
  if (isFromAnotherSite(req.method, req.headers)) {
    res.writeHead(403, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify({ error: 'Another web page may not change anything here' }))
    return
  }
  if (url.pathname === '/stream' && req.method === 'GET') return openStream(res)
  if (url.pathname === '/claude/events' && req.method === 'GET') {
    const ref = parsePrRef(url.searchParams.get('ref') ?? '', DEFAULT_REPO)
    if (ref) {
      subscribe(keyOf(ref), res)
      return
    }
  }
  if ((url.pathname === '/explain/events' || url.pathname === '/explain/page') && req.method === 'GET') {
    const ref = parsePrRef(url.searchParams.get('ref') ?? '', DEFAULT_REPO)
    if (ref && url.pathname === '/explain/events') {
      subscribe(explainKey(ref, kindOf(url)), res)
      return
    }
    if (ref) {
      void readExplainPage(ref, kindOf(url)).then((html) => {
        res.writeHead(html === null ? 404 : 200, EXPLAIN_PAGE_HEADERS)
        res.end(html ?? '<!doctype html><title>Not generated</title>')
      })
      return
    }
  }
  if (url.pathname === '/videos/file' && req.method === 'GET') {
    serveVideo(req, res, url.searchParams.get('name') ?? '')
    return
  }
  if (url.pathname === '/media' && req.method === 'GET') {
    serveMedia(req, res, url.searchParams.get('job') ?? '', url.searchParams.get('file') ?? '')
    return
  }
  if (url.pathname === '/automation/bug-file' && req.method === 'GET') {
    void loadBugFile(url.searchParams.get('path') ?? '')
      .then((file) => {
        res.writeHead(200, { 'Content-Type': file.type, 'Cache-Control': 'private, max-age=3600', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'" })
        res.end(file.body)
      })
      .catch((error: unknown) => {
        res.writeHead(error instanceof HttpError ? error.status : 502, { 'Content-Type': 'text/plain' })
        res.end(error instanceof Error ? error.message : 'failed')
      })
    return
  }
  if (url.pathname === '/orchestrator/events' && req.method === 'GET') {
    const ticket = String(url.searchParams.get('ticket') ?? '').toUpperCase()
    if (/^[A-Z][A-Z0-9]*-\d+$/.test(ticket)) {
      void runKeyOf(ticket)
        .catch(() => orchestratorKey(ticket))
        .then((key) => subscribe(key, res))
      return
    }
  }
  if (url.pathname === '/work/events' && req.method === 'GET') {
    const id = url.searchParams.get('id') ?? ''
    if (/^w-[a-z0-9]{6,20}$/.test(id)) {
      subscribe(runKey(id, url.searchParams.get('team') === '1'), res)
      return
    }
  }
  if (url.pathname === '/work/raw' && req.method === 'GET') {
    const folder = url.searchParams.get('folder') === 'design' ? 'design' : 'files'
    void readWorkFile(url.searchParams.get('id') ?? '', url.searchParams.get('name') ?? '', folder)
      .then((file) => {
        res.writeHead(200, {
          'Content-Type': file.type,
          'Cache-Control': 'private, max-age=60',
          'X-Content-Type-Options': 'nosniff',
          'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline' https:; img-src data: https:; font-src data: https:; sandbox",
        })
        res.end(file.data)
      })
      .catch((error: unknown) => {
        res.writeHead(error instanceof HttpError ? error.status : 502, { 'Content-Type': 'text/plain' })
        res.end(error instanceof Error ? error.message : 'failed')
      })
    return
  }
  if (url.pathname === '/improve/events' && req.method === 'GET') {
    subscribe(IMPROVE_KEY, res)
    return
  }
  actingAs('you', () => route(req))
    .then((payload) => ({ status: 200, payload }))
    .catch((error: unknown) => {
      if (error instanceof HttpError) return { status: error.status, payload: { error: error.message } }
      console.error('[pr-review]', error)
      return { status: 500, payload: { error: `The app made a mistake, so this did not work. Try again. It said: ${(error instanceof Error ? error.message : String(error)).split('\n')[0].slice(0, 200)}` } }
    })
    .then(({ status, payload }) => {
      res.statusCode = status
      res.setHeader('Content-Type', 'application/json')
      res.end(JSON.stringify(payload))
    })
}
