import { randomId } from '../lib/randomId'
import { type QueuedJob, type QueuedOrder, queueOrder, readQueue, rememberQueue } from './queue'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  createVmWorktree,
  fetchFingerprint,
  fetchOrderLog,
  fetchReview,
  saveOrderEntry,
  fetchSkill,
  fetchTargets,
  fetchWorktreeState,
  type PrData,
  saveReview,
  startClaudeRun,
  placePrSession,
  startPrSession,
  stopClaudeRun,
  type VmTargets,
  fetchPr,
} from '../api'
import type { ParsedDiff } from '../lib/diff'
import { formatPrRef } from '../lib/prRef'
import type { ViewedState } from '../lib/viewed'
import type { DiffLine } from '../lib/diff'
import { ASK_SESSION, withAnswer, withoutUnanswered, withSuggestionAdded } from './answers'
import { pickSession } from './sessionPick'
import { startSessionFor } from './sessionStart'
import { walkthroughFolder } from './walkthroughFolder'
import { useBtw } from '../lib/useBtw'
import { useTopic } from '../lib/stream/useTopic'
import { prTopic } from '../lib/topics'
import { askPrompt, commentFollowUpPrompt, explainPrompt, fieldsPrompt, followUpPrompt, orderPrompt, parseFields, type PrContext, sessionAskPrompt, stepAskPrompt } from './prompts'
import { endOf } from '../factory/prOver'
import { withRepliesRead } from '../factory/prFacts'
import { answersInPlace, runName, STOPPED_BY_YOU } from '../factory/runText'
import { reviewRequestPrompt, SESSION_IN_USE } from './sendReview'
import { checkoutVerdict } from './ownChanges'
import { createSessionWish } from './sessionWish'
import { buildThreads, type CommentThread, repliesToRead, transcriptOf } from './threads'
import { assignSections, parsePlan, pendingFiles, snapshotKeys, UNSORTED_ID } from './sections'
import { carriedText, carryNote, withCarriedComment } from './carry'
import { type AfterReview, failReview, finishReview, keysOfCycle, mapOpenCycle, withOpenCycle, withoutRequest, withRunHandled, withStepIds } from './afterReview'
import { type CheckedOrderEntry, checkOrder, keptOrder, mergePlacement, orderModeOf, placePrompt, placeUnsorted, rememberLoggedModes, rememberOrderMode, repairPrompt } from './orderCheck'
import {
  ASK_KIND,
  emptyReview,
  FIELDS_KIND,
  EXPLAIN_KIND,
  explainKey,
  openCycle,
  type OrderEntry,
  type QuestionThread,
  REPLY_KIND,
  type ReviewComment,
  type ReviewCycle,
  type ReviewState,
  type ReviewTarget,
} from './types'
import { useClaudeRun } from './useClaudeRun'
import { plainFailure } from '../lib/gitWords'

interface Inputs {
  data: PrData | null
  parsed: ReadonlyMap<string, ParsedDiff>
  viewedRef: { current: ViewedState }
  reload: () => void
  prFresh: boolean
  stackedBranchesRef?: { current: string[] }
  typesFirstRef?: { current: boolean }
}

export type NewComment = Pick<ReviewComment, 'sectionId' | 'path' | 'lineKey' | 'lineLabel' | 'excerpt' | 'text' | 'replyTo'>

const rawMessage = (failure: unknown) => (failure instanceof Error ? failure.message : String(failure))
const message = (failure: unknown) => plainFailure(rawMessage(failure))
const askFailed = (failure: unknown) => (message(failure) === rawMessage(failure) ? `The machine did not say where Claude can work: ${rawMessage(failure)}` : message(failure))

const isReviewState = (value: unknown): value is ReviewState =>
  typeof value === 'object' && value !== null && Array.isArray((value as ReviewState).cycles)

const MAX_SAVE_ATTEMPTS = 5

const toReviewState = (value: unknown): ReviewState =>
  isReviewState(value) ? { ...emptyReview(), ...value } : emptyReview()

const LOST_ORDER_MS = 30 * 60_000

const SERVER_APPLIES_WITHIN_MS = 25_000
const SERVER_CHECK_EVERY_MS = 2000

const linesIn = (pending: { ranges: [number, number][] }[]) =>
  pending.reduce((sum, file) => sum + file.ranges.reduce((lines, [start, end]) => lines + end - start + 1, 0), 0)

interface TargetLookup {
  pending: Promise<VmTargets> | null
  value: VmTargets | null
}

type OrderOptions = QueuedOrder

const HELD_REFRESH_MS = 30_000

const targetLookups = new Map<string, TargetLookup>()
const wantsNewSession = new Set<string>()

const trackLookup = (ref: string, work: Promise<VmTargets>): Promise<VmTargets> => {
  const before = targetLookups.get(ref)?.value ?? null
  const pending = work.then(
    (value) => {
      targetLookups.set(ref, { pending: null, value })
      return value
    },
    (failure: unknown) => {
      targetLookups.set(ref, { pending: null, value: before })
      throw failure
    },
  )
  targetLookups.set(ref, { pending, value: before })
  return pending
}

const lookUpTargets = (ref: string, branch: string, fresh: boolean): Promise<VmTargets> => {
  const known = targetLookups.get(ref)
  if (known?.pending) return known.pending
  if (!fresh && known?.value) return Promise.resolve(known.value)
  return trackLookup(ref, fetchTargets(ref, branch))
}

const lookUpWithWorktree = (ref: string, branch: string): Promise<VmTargets> => {
  const known = targetLookups.get(ref)
  if (known?.pending) return known.pending
  return trackLookup(
    ref,
    (async () => {
      const found = known?.value && known.value.worktrees.length > 0 ? known.value : await fetchTargets(ref, branch)
      if (found.worktrees.length > 0) return found
      if (!found.canCreate) throw new Error(`The branch ${branch} has no folder on this PR's machine, and the repository is not there to make one. Clone it on that machine, or choose another machine.`)
      const created = await createVmWorktree(ref, branch)
      if (created.error) throw new Error(created.error)
      return fetchTargets(ref, branch)
    })(),
  )
}

export const useReview = ({ data, parsed, viewedRef, reload, prFresh, stackedBranchesRef, typesFirstRef }: Inputs) => {
  const refKey = data ? formatPrRef(data.ref) : null
  const [state, setState] = useState<ReviewState>(emptyReview)
  const [loadedFor, setLoadedFor] = useState<string | null>(null)
  const [targets, setTargets] = useState<VmTargets | null>(null)
  const [targetsLoading, setTargetsLoading] = useState(false)
  const [newSessionAsks, setNewSessionAsks] = useState(0)
  const [error, setErrorState] = useState<string | null>(null)
  const errorRef = useRef<string | null>(null)
  const setError = useCallback((next: string | null) => {
    errorRef.current = next
    setErrorState(next)
  }, [])
  const [askFailure, setAskFailure] = useState<{ draft: string; text: string } | null>(null)
  const [sectionId, setSectionId] = useState<string | null>(null)
  const [orderLog, setOrderLog] = useState<CheckedOrderEntry[]>([])
  const orderLogRef = useRef(orderLog)
  orderLogRef.current = orderLog
  useEffect(() => rememberLoggedModes(orderLog), [orderLog])
  const headCheckStarted = useRef<string | null>(null)
  const [headCheckedFor, setHeadCheckedFor] = useState<string | null>(null)
  useEffect(() => {
    void fetchOrderLog()
      .then(({ entries }) => setOrderLog(entries))
      .catch(() => undefined)
  }, [])
  const run = useClaudeRun(refKey)
  const orderRunning = run?.kind === 'order' && run.status === 'running' ? run.id : null
  useEffect(() => {
    if (!orderRunning) return
    const timer = window.setTimeout(() => {
      void fetchOrderLog()
        .then(({ entries }) => setOrderLog(entries))
        .catch(() => undefined)
    }, 3000)
    return () => window.clearTimeout(timer)
  }, [orderRunning])
  const [queue, setQueueState] = useState<QueuedJob[]>([])
  const queueRef = useRef<QueuedJob[]>([])
  const [queuePaused, setQueuePaused] = useState<string | null>(null)
  const [holdChecking, setHoldChecking] = useState(false)
  const [autoOrder, setAutoOrder] = useState<{ from: PrData | null; cycle: number } | null>(null)
  const awaitingStart = useRef<string | null>(null)
  const adoptLatestRef = useRef<() => void>(() => undefined)

  const stateRef = useRef(state)
  stateRef.current = state
  const dataRef = useRef(data)
  dataRef.current = data
  const parsedRef = useRef(parsed)
  parsedRef.current = parsed
  const saveQueue = useRef<Promise<unknown>>(Promise.resolve())
  const pendingRef = useRef<((current: ReviewState) => ReviewState)[]>([])
  const revisionRef = useRef(0)
  const refKeyRef = useRef(refKey)
  refKeyRef.current = refKey

  const persist = useCallback(async (key: string) => {
    for (let attempt = 0; attempt < MAX_SAVE_ATTEMPTS; attempt++) {
      const included = pendingRef.current.length
      if (included === 0 || refKeyRef.current !== key) return
      const saved = await saveReview(key, stateRef.current, revisionRef.current)
      if (refKeyRef.current !== key) return
      if (saved !== 'conflict') {
        revisionRef.current = saved.revision
        pendingRef.current.splice(0, included)
        return
      }
      const latest = toReviewState((await fetchReview(key)).review)
      if (refKeyRef.current !== key) return
      revisionRef.current = latest.revision ?? 0
      stateRef.current = pendingRef.current.reduce((state, change) => change(state), latest)
      setState(stateRef.current)
    }
    throw new Error('it kept changing in another tab')
  }, [])

  const update = useCallback(
    (change: (current: ReviewState) => ReviewState) => {
      if (!refKey) return
      const next = change(stateRef.current)
      stateRef.current = next
      setState(next)
      pendingRef.current.push(change)
      saveQueue.current = saveQueue.current
        .then(() => persist(refKey))
        .catch((failure: unknown) => setError(`Your last change is not saved yet. Keep this page open: it is saved with your next change. (${message(failure)})`))
    },
    [refKey, persist],
  )

  useEffect(() => {
    setLoadedFor(null)
    setOrderBlocked(null)
    setSessionWanted(null)
    setTargets(refKey ? (targetLookups.get(refKey)?.value ?? null) : null)
    queueRef.current = refKey ? readQueue(refKey) : []
    setQueueState(queueRef.current)
    setQueuePaused(null)
    setError(null)
    setSectionId(null)
    stateRef.current = emptyReview()
    pendingRef.current = []
    revisionRef.current = 0
    setState(stateRef.current)
    if (!refKey) return
    let current = true
    fetchReview(refKey)
      .then(({ review }) => {
        if (!current) return
        stateRef.current = toReviewState(review)
        revisionRef.current = stateRef.current.revision ?? 0
        setState(stateRef.current)
        setLoadedFor(refKey)
      })
      .catch((failure: unknown) => current && setError(message(failure)))
    return () => {
      current = false
    }
  }, [refKey])

  useEffect(() => {
    if (!refKey) return
    const adoptLatest = () => {
      if (pendingRef.current.length > 0) return
      void fetchReview(refKey)
        .then(({ review }) => {
          const latest = toReviewState(review)
          if (refKeyRef.current !== refKey || pendingRef.current.length > 0) return
          if ((latest.revision ?? 0) === revisionRef.current) return
          revisionRef.current = latest.revision ?? 0
          stateRef.current = latest
          setState(latest)
        })
        .catch(() => undefined)
    }
    adoptLatestRef.current = adoptLatest
    window.addEventListener('focus', adoptLatest)
    return () => window.removeEventListener('focus', adoptLatest)
  }, [refKey])

  const followLookup = useCallback(async (ref: string, lookup: Promise<VmTargets>) => {
    setTargetsLoading(true)
    setError(null)
    try {
      const found = await lookup
      if (refKeyRef.current === ref) setTargets(found)
    } catch (failure) {
      wantsNewSession.delete(ref)
      if (refKeyRef.current === ref) setError(message(failure))
    } finally {
      if (refKeyRef.current === ref) setTargetsLoading(false)
    }
  }, [])

  useEffect(() => {
    setTargetsLoading(false)
    const pending = refKey ? targetLookups.get(refKey)?.pending : null
    if (refKey && pending) void followLookup(refKey, pending)
  }, [refKey, followLookup])

  const refreshTargets = useCallback(async () => {
    const pr = dataRef.current
    if (!pr) return
    const ref = formatPrRef(pr.ref)
    await followLookup(ref, lookUpTargets(ref, pr.pr.headRef, true))
  }, [followLookup])

  const prFolder = useCallback(async (): Promise<string> => {
    const pr = dataRef.current
    if (!pr) throw new Error('No PR loaded.')
    const found = await lookUpWithWorktree(formatPrRef(pr.ref), pr.pr.headRef)
    const tree = found.worktrees[0]
    if (!tree) throw new Error(`The branch ${pr.pr.headRef} has no folder on this PR's machine.`)
    return tree.path
  }, [])

  const startNewSession = useCallback(async () => {
    const pr = dataRef.current
    if (!pr) return
    const ref = formatPrRef(pr.ref)
    wantsNewSession.add(ref)
    await followLookup(ref, lookUpWithWorktree(ref, pr.pr.headRef))
    setNewSessionAsks((count) => count + 1)
  }, [followLookup])

  const [sessionWanted, setSessionWanted] = useState<string | null>(null)
  const [sessionWish] = useState(createSessionWish)
  // Taking the session away is your choice too: the app does not pick it again by itself.
  const chooseTarget = useCallback(
    (target: ReviewTarget | null) => {
      setSessionWanted(null)
      if (target) sessionWish.choose()
      update((current) => ({ ...current, target, asksForSession: target === null }))
    },
    [update],
  )
  // The fork's run is already going on the server: what you press now waits for it instead of being refused.
  const chooseForkedTarget = useCallback(
    (target: ReviewTarget, runId: string) => {
      awaitingStart.current = runId
      chooseTarget(target)
    },
    [chooseTarget],
  )

  const pickByItself = useCallback(async (): Promise<{ why: string; fresh: boolean } | null> => {
    const pr = dataRef.current
    if (!pr) return { why: 'The pull request is not loaded yet. Try again in a moment.', fresh: false }
    if (stateRef.current.asksForSession) return { why: 'You ended the conversation of this PR', fresh: false }
    const ref = formatPrRef(pr.ref)
    const pick = pickSession(await lookUpTargets(ref, pr.pr.headRef, true))
    if ('ask' in pick) return { why: pick.ask, fresh: pick.fresh === true }
    if (refKeyRef.current === ref && !stateRef.current.target) chooseTarget(pick.use)
    return null
  }, [chooseTarget])

  // No session anywhere for this PR: start one where the app places it, so what you asked goes out.
  const [startingNote, setStartingNote] = useState<string | null>(null)
  const freshFork = useRef<{ ref: string; runId: string } | null>(null)
  const startSession = useCallback(async (): Promise<boolean> => {
    const pr = dataRef.current
    if (!pr) return false
    const ref = formatPrRef(pr.ref)
    setStartingNote('Starting Claude…')
    const started = await startSessionFor({
      place: () => placePrSession(ref),
      start: (machine) => startPrSession(ref, { machine, branch: pr.pr.headRef }),
      told: setStartingNote,
    })
    setStartingNote(null)
    if ('failed' in started) {
      errorRef.current = started.failed
      return false
    }
    if (refKeyRef.current !== ref) return false
    if (stateRef.current.target) return true
    if (started.runId) {
      freshFork.current = { ref, runId: started.runId }
      chooseForkedTarget(started.target, started.runId)
    } else chooseTarget(started.target)
    void followLookup(ref, lookUpTargets(ref, pr.pr.headRef, true))
    return true
  }, [chooseTarget, chooseForkedTarget, followLookup])

  const worktreePath = useCallback(
    () =>
      walkthroughFolder({
        session: () => stateRef.current.target,
        pick: pickByItself,
        start: async () => ((await startSession()) ? null : (errorRef.current ?? 'Claude could not start')),
        folder: prFolder,
      }),
    [pickByItself, startSession, prFolder],
  )

  // `goOn` is what you pressed: it runs by itself once a session is chosen.
  // You said Start: take the free session, or a new one when there is nothing to choose from.
  const startHere = useCallback(async () => {
    const pr = dataRef.current
    if (!pr) return
    const ref = formatPrRef(pr.ref)
    const lookup = lookUpTargets(ref, pr.pr.headRef, true)
    await followLookup(ref, lookup)
    const pick = pickSession(await lookup)
    if (refKeyRef.current !== ref || stateRef.current.target) return
    if ('use' in pick) chooseTarget(pick.use)
    else if (pick.fresh) await startNewSession()
  }, [followLookup, chooseTarget, startNewSession])

  const ensureTarget = useCallback(async (goOn?: () => unknown): Promise<boolean> => {
    if (stateRef.current.target) return true
    // What you press now replaces what you pressed before, so an old Send review cannot go out with a question.
    sessionWish.forget()
    const picked = await pickByItself().catch((failure: unknown) => ({ why: askFailed(failure), fresh: true }))
    // A session chosen while the machine was asked, such as a fork of the lead, is the one this press waits for.
    if (picked === null || stateRef.current.target) return true
    // A question or a message starts a session by itself; ordering and sending a review still ask where.
    if (picked.fresh && !goOn) return startSession()
    const why = picked.why
    const pr = dataRef.current
    if (goOn && pr) sessionWish.keep(formatPrRef(pr.ref), goOn)
    setSessionWanted(goOn ? `${why} · goes on by itself once you choose` : why)
    setError(null)
    errorRef.current = 'Choose where Claude works first, then press it again.'
    return false
  }, [pickByItself, startSession])

  useEffect(() => {
    if (!refKey || loadedFor !== refKey || !wantsNewSession.has(refKey) || !targets) return
    const tree = targets.worktrees[0]
    if (!tree) return
    wantsNewSession.delete(refKey)
    if (!state.target) chooseTarget({ cwd: tree.path, worktree: tree.path, sessionId: randomId(), started: false })
  }, [refKey, loadedFor, targets, state.target, chooseTarget, newSessionAsks])

  const context = (): PrContext | null => {
    const pr = dataRef.current
    const target = stateRef.current.target
    if (!pr || !target) return null
    return {
      repo: `${pr.ref.owner}/${pr.ref.repo}`,
      number: pr.ref.number,
      title: pr.pr.title,
      baseRef: pr.pr.baseRef,
      headRef: pr.pr.headRef,
      headSha: pr.pr.headSha,
      worktree: target.worktree,
    }
  }

  const launch = useCallback(
    async (kind: string, prompt: string, after?: AfterReview, orderMode?: 'place' | 'repair') => {
      const target = stateRef.current.target
      if (!refKey || !target) {
        setError('Choose where Claude works first.')
        return null
      }
      setError(null)
      try {
        const { run: started } = await startClaudeRun(refKey, {
          kind,
          prompt,
          path: target.cwd,
          sessionId: target.sessionId,
          resume: target.started,
          ...(after ? { after } : {}),
          ...(orderMode ? { orderMode } : {}),
        })
        awaitingStart.current = started.id
        return started
      } catch (failure) {
        setError(message(failure))
        return null
      }
    },
    [refKey],
  )

  const recordOrder = useCallback((entry: Partial<CheckedOrderEntry> & { id: string }) => {
    void saveOrderEntry(entry)
      .then(({ entries }) => setOrderLog(entries))
      .catch((failure: unknown) => setError(`How it was prepared could not be saved: ${message(failure)}`))
  }, [])

  const applyOrder = useCallback(
    (plans: Parameters<typeof assignSections>[0], keptIds: ReadonlySet<string> | null, before: (current: ReviewState) => ReviewState | null) => {
      const previous = keysOfCycle(stateRef.current.cycles[stateRef.current.cycles.length - 2])
      const { sections, placed } = placeUnsorted(assignSections(plans, parsedRef.current, viewedRef.current, previous), parsedRef.current)
      const renamed = new Map(plans.flatMap((plan, position) => (keptIds?.has(plan.id) ? [[plan.id, `s${position + 1}`] as const] : [])))
      update((current) => {
        const next = before(current)
        if (next === null) return current
        const open = next.cycles[next.cycles.length - 1]
        if (!open) return next
        const moved = withStepIds(next, open, renamed)
        return {
          ...mapOpenCycle(next, () => ({
            ...moved.cycle,
            sections,
            carried: false,
            before: undefined,
            lineKeys: snapshotKeys(parsedRef.current),
            headSha: dataRef.current?.pr.headSha ?? open.headSha,
          })),
          ...(moved.toolNotes ? { toolNotes: moved.toolNotes } : {}),
        }
      })
      setSectionId((selected) => {
        const kept = selected ? renamed.get(selected) : undefined
        return kept && sections.some((candidate) => candidate.id === kept) ? kept : (sections[0]?.id ?? null)
      })
      return { sections, placed }
    },
    [update],
  )

  // The last guard, for a page that was open while the PR merged. The buttons are gone already (`offerOf`).
  const refusedWhenOver = (what: string): boolean => {
    const end = endOf(dataRef.current?.pr.state)
    if (end) setError(`This PR is ${end}, so ${what}.`)
    return end !== null
  }

  const generateOrderRef = useRef<(options: OrderOptions) => Promise<unknown>>(async () => undefined)
  const sendReviewRef = useRef<(options?: { skipCheck?: boolean }) => Promise<unknown>>(async () => undefined)
  const generateOrder = useCallback(async (options: OrderOptions) => {
    if (refusedWhenOver('there is nothing left to prepare')) return
    if (!(await ensureTarget(() => generateOrderRef.current(options)))) return
    if (!isFree()) return setQueue(queueOrder(queueRef.current, options, randomId()))
    if (options.fresh) update((current) => (current.target ? { ...current, target: { ...current.target, sessionId: randomId(), started: false } } : current))
    const pr = context()
    if (!pr) return setError('Choose where Claude works first.')
    const pending = pendingFiles(parsedRef.current, viewedRef.current)
    if (pending.length === 0) return setError('Nothing left to review: every changed line is viewed.')
    const standing = openCycle(stateRef.current)
    const kept = options.keep && standing?.sections ? keptOrder(standing.sections, parsedRef.current, viewedRef.current, standing.lineKeys) : null
    if (kept && kept.unplaced.length === 0) {
      applyOrder(kept.plans, new Set(kept.plans.map((plan) => plan.id)), (current) => current)
      return
    }
    let skill: string
    let typesFirst: string | null = null
    try {
      const fetched = await fetchSkill()
      skill = fetched.text
      typesFirst = options.typesFirst ? fetched.typesFirst : null
    } catch (failure) {
      return setError(`Could not read the rules for preparing a review: ${message(failure)}`)
    }
    update((current) => withOpenCycle(current, pr.headSha))
    const cycleNumber = stateRef.current.cycles.length
    const lastReviewedSha = stateRef.current.cycles.filter((cycle) => cycle.sentAt !== null).slice(-1)[0]?.headSha ?? null
    const started = await launch(
      'order',
      kept
        ? placePrompt(pr, kept, cycleNumber, skill, typesFirst)
        : orderPrompt(pr, pending, cycleNumber, skill, typesFirst, options.reason, { stackedBranches: stackedBranchesRef?.current ?? [], lastReviewedSha }),
      undefined,
      kept ? 'place' : undefined,
    )
    if (!started || !refKey) return
    if (kept) rememberOrderMode(started.id, { kind: 'place' })
    recordOrder({
      ...(kept ? { mode: 'place' as const } : {}),
      id: started.id,
      pr: refKey,
      cycle: cycleNumber,
      reason: options.reason,
      typesFirst: options.typesFirst,
      headSha: pr.headSha,
      sessionId: started.sessionId,
      pendingFiles: (kept?.unplaced ?? pending).length,
      pendingLines: linesIn(kept?.unplaced ?? pending),
      startedAt: started.startedAt,
      status: 'running',
    })
  }, [launch, update, viewedRef, recordOrder, refKey, applyOrder, ensureTarget])
  generateOrderRef.current = generateOrder

  const activeRunId = run?.status === 'running' ? run.id : null
  useEffect(() => {
    if (!refKey || loadedFor !== refKey) return
    const lost = orderLog.filter(
      (entry) => entry.pr === refKey && entry.status === 'running' && entry.id !== activeRunId && entry.id !== awaitingStart.current && Date.now() - Date.parse(entry.startedAt) > LOST_ORDER_MS,
    )
    for (const entry of lost) recordOrder({ id: entry.id, status: 'error', error: 'lost: the run ended without an answer', finishedAt: new Date().toISOString() })
  }, [orderLog, activeRunId, loadedFor, refKey, recordOrder])

  const [orderBlocked, setOrderBlocked] = useState<{ reason: string; typesFirst: boolean; keep: boolean } | null>(null)
  const retryOrder = useCallback(
    (inNewSession: boolean) => {
      const blocked = orderBlocked
      const target = stateRef.current.target
      if (!blocked || !target) return
      setOrderBlocked(null)
      if (inNewSession) update((current) => ({ ...current, target: { ...target, sessionId: randomId(), started: false } }))
      void generateOrder({ typesFirst: blocked.typesFirst, reason: blocked.reason, keep: blocked.keep && !inNewSession })
    },
    [orderBlocked, update, generateOrder],
  )
  const keepFirstOrder = useCallback(
    (repairRunId: string) => {
      const mode = orderModeOf(repairRunId)
      if (mode?.kind !== 'repair' || !mode.first) return setError('This browser no longer has the first steps.')
      applyOrder(mode.first, null, (current) => current)
      recordOrder({ id: repairRunId, kept: 'first' })
    },
    [applyOrder, recordOrder],
  )

  const runRef = useRef(run)
  runRef.current = run
  const afterSend = useCallback(
    (headSha: string): AfterReview => ({ headSha, typesFirst: typesFirstRef?.current ?? false, stackedBranches: stackedBranchesRef?.current ?? [] }),
    [],
  )
  const holdReview = useCallback(
    (reason: string, waitsFor: 'branch' | 'session', forRun?: string) =>
      update((current) =>
        mapOpenCycle(current, (open) => {
          const at = new Date().toISOString()
          return { ...open, sentAt: null, held: { ...open.held, reason, since: open.held?.since ?? at, by: 'check', waitsFor, forRun, checkedAt: at, after: afterSend(open.headSha) } }
        }),
      ),
    [update, afterSend],
  )

  const sendingReview = useRef(false)
  const sendReview = useCallback(
    async (options: { skipCheck?: boolean } = {}) => {
      if (refusedWhenOver('a review cannot change it')) return
      if (!(await ensureTarget(() => sendReviewRef.current(options)))) return
      const pr = context()
      const cycle = openCycle(stateRef.current)
      if (!pr || !refKey || !cycle || cycle.comments.length === 0 || sendingReview.current) return
      if (runRef.current?.status === 'running') return holdReview(`Claude is busy: ${runName(runRef.current.kind).toLowerCase()}`, 'session', runRef.current.id)
      sendingReview.current = true
      try {
        let ownChanges = 0
        if (!options.skipCheck) {
          setHoldChecking(true)
          try {
            const found = checkoutVerdict(stateRef.current, await fetchWorktreeState(refKey, pr.worktree))
            if (found.busy) return holdReview(found.reason ?? 'somebody works in the folder of this PR', 'branch')
            ownChanges = found.ownChanges
          } catch (failure) {
            return setError(`Could not look into the folder of this PR, so the review was not sent. Try again: ${message(failure)}`)
          } finally {
            setHoldChecking(false)
          }
        }
        let rules: string
        try {
          rules = (await fetchSkill()).reply
        } catch (failure) {
          return setError(`Could not read the rules for answering a review: ${message(failure)}`)
        }
        const prompt = reviewRequestPrompt(stateRef.current, pr, rules, ownChanges)
        if (!prompt) return
        const started = await launch('review', prompt, afterSend(pr.headSha))
        const keysAtSend = snapshotKeys(parsedRef.current)
        if (started) {
          update((current) =>
            mapOpenCycle(current, (open) => ({ ...open, sentAt: new Date().toISOString(), held: null, lineKeys: Object.keys(open.lineKeys).length > 0 ? open.lineKeys : keysAtSend })),
          )
        }
      } finally {
        sendingReview.current = false
      }
    },
    [launch, update, refKey, holdReview, ensureTarget],
  )

  const cancelHold = useCallback(() => update((current) => mapOpenCycle(current, (open) => ({ ...open, held: null }))), [update])

  const held = openCycle(state)?.held ?? null
  const adoptNow = useCallback(() => adoptLatestRef.current(), [])
  const topic = data && refKey ? prTopic({ repo: `${data.ref.owner}/${data.ref.repo}`, number: data.ref.number }) : null
  useTopic(topic ? [topic] : null, adoptNow, { downMs: HELD_REFRESH_MS, first: false })

  const waitedRunEnded = held?.forRun !== undefined && run !== null && run.id === held.forRun && run.status !== 'running' && state.handledRuns.includes(run.id)
  sendReviewRef.current = sendReview
  const chosenSession = state.target?.sessionId ?? null
  useEffect(() => {
    if (chosenSession !== null) void sessionWish.take(refKey)?.()
  }, [chosenSession, refKey])
  useEffect(() => {
    if (waitedRunEnded) void sendReviewRef.current()
  }, [waitedRunEnded])

  const setQueue = useCallback(
    (next: QueuedJob[]) => {
      queueRef.current = next
      setQueueState(next)
      if (refKey) rememberQueue(refKey, next)
    },
    [refKey],
  )

  const startedElsewhere = run?.status === 'running' && run.id !== awaitingStart.current ? run.id : null
  useEffect(() => {
    if (startedElsewhere) adoptLatestRef.current()
  }, [startedElsewhere])

  const isFree = () => runRef.current?.status !== 'running' && awaitingStart.current === null && queueRef.current.length === 0

  const submit = useCallback(
    async (kind: string, prompt: string, text: string): Promise<boolean> => {
      if (!stateRef.current.target) {
        setError('Choose where Claude works first.')
        return false
      }
      if (isFree()) return (await launch(kind, prompt)) !== null
      setQueue([...queueRef.current, { id: randomId(), kind, prompt, text }])
      return true
    },
    [launch, setQueue],
  )

  const side = useBtw(data && refKey ? { kind: 'pr', ref: refKey } : null)
  const askAside = side.ask
  // Ask never waits: a busy session is answered for by a copy of it.
  const askNow = useCallback(
    async (kind: string, prompt: string, text: string): Promise<boolean> => {
      if (!stateRef.current.target) {
        setError('Claude has not started on this PR yet. Choose where it works first.')
        return false
      }
      if (isFree()) return (await launch(kind, prompt)) !== null
      // The fork of the lead is still being made: no copy of it can answer yet, so the question waits for it.
      const fork = freshFork.current?.ref === refKey ? freshFork.current.runId : null
      if (fork && (runRef.current?.id !== fork || runRef.current.status === 'running')) {
        setQueue([...queueRef.current, { id: randomId(), kind, prompt, text }])
        return true
      }
      return askAside(text, kind === ASK_SESSION ? {} : { about: kind, prompt })
    },
    [launch, askAside, setQueue, refKey],
  )

  const addChat = useCallback(
    (text: string) => update((current) => ({ ...current, chat: [...current.chat, { role: 'me', text, at: new Date().toISOString() }] })),
    [update],
  )

  const sendChat = useCallback(
    async (text: string) => {
      if (!(await ensureTarget())) {
        setError(errorRef.current)
        return false
      }
      if (!isFree()) {
        if (!stateRef.current.target) return false
        setQueue([...queueRef.current, { id: randomId(), kind: 'chat', prompt: text, text }])
        return true
      }
      const started = await launch('chat', text)
      if (started) addChat(text)
      return started !== null
    },
    [launch, addChat, setQueue, ensureTarget],
  )

  const unqueue = useCallback((id: string) => setQueue(queueRef.current.filter((job) => job.id !== id)), [setQueue])

  const runIsSettled = run?.status !== 'running' && (awaitingStart.current === null || awaitingStart.current === run?.id)
  useEffect(() => {
    if (run && awaitingStart.current === run.id && run.status !== 'running') awaitingStart.current = null
    const next = queue[0]
    if (!runIsSettled || !next || queuePaused !== null || loadedFor !== refKey || !stateRef.current.target) return
    if (run && run.status !== 'running' && !stateRef.current.handledRuns.includes(run.id)) return
    if (next.order) {
      setQueue(queueRef.current.filter((job) => job.id !== next.id))
      void generateOrderRef.current(next.order)
      return
    }
    awaitingStart.current = 'queued'
    void launch(next.kind, next.prompt).then((started) => {
      if (!started) {
        awaitingStart.current = null
        return
      }
      setQueue(queueRef.current.filter((job) => job.id !== next.id))
      if (next.kind === 'chat') addChat(next.text)
    })
  }, [run, runIsSettled, queue, queuePaused, launch, setQueue, addChat, loadedFor, refKey, state.handledRuns])

  const appendToCommentChat = useCallback(
    (id: number, role: 'me' | 'claude', text: string) =>
      update((current) => ({
        ...current,
        commentChats: {
          ...current.commentChats,
          [String(id)]: [...(current.commentChats?.[String(id)] ?? []), { role, text, at: new Date().toISOString() }],
        },
      })),
    [update],
  )

  const askOnComment = useCallback(
    async (id: number, text: string) => {
      const pr = (await ensureTarget()) ? context() : null
      const thread = buildThreads(stateRef.current).find((candidate) => candidate.id === id)
      if (!pr || !thread) return false
      const sent = await askNow(`${REPLY_KIND}${id}`, commentFollowUpPrompt(pr, thread, transcriptOf(thread), text), text)
      if (sent) appendToCommentChat(id, 'me', text)
      return sent
    },
    [askNow, appendToCommentChat, ensureTarget],
  )

  const explain = useCallback(
    async (sectionId: string, path: string, lines: DiffLine[]) => {
      const pr = context()
      const target = stateRef.current.cycles[stateRef.current.cycles.length - 1]?.sections?.find(
        (candidate) => candidate.id === sectionId,
      )
      if (!pr || !target) return setError('Choose where Claude works first.')
      await submit(`${EXPLAIN_KIND}${explainKey(sectionId, path)}`, explainPrompt(pr, target, path, lines), `Explain ${path.slice(path.lastIndexOf('/') + 1)}`)
    },
    [submit],
  )

  const explainFields = useCallback(
    async (sectionId: string, title: string, shown: { path: string; lines: DiffLine[] }[]) => {
      const pr = context()
      const steps = stateRef.current.cycles[stateRef.current.cycles.length - 1]?.sections ?? []
      if (!pr) return setError('Choose where Claude works first.')
      await submit(
        `${FIELDS_KIND}${sectionId}`,
        fieldsPrompt(
          pr,
          title,
          shown,
          steps.filter((step) => step.kind !== 'orientation').map((step) => ({ id: step.id, title: step.title })),
        ),
        `Explain fields of ${title}`,
      )
    },
    [submit],
  )

  const appendToThread = useCallback(
    (id: number, role: 'me' | 'claude', text: string) =>
      update((current) => ({
        ...current,
        questions: current.questions.map((thread) =>
          thread.id === id
            ? { ...thread, messages: [...thread.messages, { role, text, at: new Date().toISOString() }] }
            : thread,
        ),
      })),
    [update],
  )

  const [startingAskId, setStartingAskId] = useState<number | null>(null)
  const startQuestion = useCallback(
    async (thread: Omit<QuestionThread, 'id' | 'messages'>, draft: string, text: string, promptFor: (pr: PrContext) => string): Promise<boolean> => {
      const id = stateRef.current.nextCommentId
      update((current) => ({
        ...current,
        questions: [...current.questions, { ...thread, id, messages: [{ role: 'me', text, at: new Date().toISOString() }] }],
        nextCommentId: Math.max(current.nextCommentId, id + 1),
      }))
      setStartingAskId(id)
      setAskFailure(null)
      setError(null)
      try {
        const pr = (await ensureTarget()) ? context() : null
        if (pr && (await askNow(`${ASK_KIND}${id}`, promptFor(pr), text))) return true
      } finally {
        setStartingAskId(null)
      }
      update((current) => ({ ...current, questions: current.questions.filter((candidate) => candidate.id !== id) }))
      setAskFailure({ draft, text: errorRef.current ?? 'The question could not be sent, and the app got no reason.' })
      return false
    },
    [askNow, update, ensureTarget],
  )
  const ask = useCallback(
    (path: string, line: DiffLine, contextLines: DiffLine[], text: string, draft: string) => {
      const lineLabel = line.newNo !== null ? `line ${line.newNo}` : `removed line ${line.oldNo}`
      return startQuestion({ path, lineKey: line.key, lineLabel, excerpt: line.text }, draft, text, (pr) => askPrompt(pr, path, lineLabel, contextLines, text))
    },
    [startQuestion],
  )
  const askAboutStep = useCallback(
    (step: { id: string; title: string; why: string; keys: Record<string, string[]> }, text: string, draft: string) =>
      startQuestion({ path: '', lineKey: '', lineLabel: `Step "${step.title}"`, excerpt: '', sectionId: step.id }, draft, text, (pr) => stepAskPrompt(pr, { title: step.title, why: step.why, paths: Object.keys(step.keys) }, text)),
    [startQuestion],
  )
  const askSession = useCallback(async (text: string) => {
    if (await ensureTarget()) return askNow(ASK_SESSION, sessionAskPrompt(text), text)
    setError(errorRef.current)
    return false
  }, [askNow, ensureTarget])

  const followUp = useCallback(
    async (id: number, text: string) => {
      const thread = stateRef.current.questions.find((candidate) => candidate.id === id)
      if (!thread || !(await ensureTarget())) return false
      const sent = await askNow(`${ASK_KIND}${id}`, followUpPrompt(thread.path || thread.lineLabel, thread.path ? thread.lineLabel : '', text), text)
      if (sent) appendToThread(id, 'me', text)
      return sent
    },
    [askNow, appendToThread, ensureTarget],
  )

  const deleteThread = useCallback(
    (id: number) =>
      update((current) => ({ ...current, questions: current.questions.filter((thread) => thread.id !== id) })),
    [update],
  )

  const [carryingTo, setCarryingTo] = useState<string | null>(null)
  const carryToPr = useCallback(
    async (thread: CommentThread, number: number) => {
      if (!refKey || carryingTo !== null) return
      const otherRef = `${refKey.slice(0, refKey.indexOf('#'))}#${number}`
      const text = carriedText(thread, refKey)
      setCarryingTo(`${thread.id}:${number}`)
      try {
        const other = await fetchPr(otherRef)
        for (let attempt = 0; ; attempt++) {
          const stored = toReviewState((await fetchReview(otherRef)).review)
          const inFlight = stored.cycles[stored.cycles.length - 1]
          if (inFlight && inFlight.sentAt !== null && inFlight.finishedAt === null) throw new Error('Claude is working on its review now; try again when it has answered')
          const next = withCarriedComment(withOpenCycle(stored, other.pr.headSha), text)
          if (next === stored) break
          const saved = await saveReview(otherRef, next, stored.revision ?? 0)
          if (saved !== 'conflict') break
          if (attempt >= MAX_SAVE_ATTEMPTS) throw new Error('its review kept changing in another tab')
        }
        const key = String(thread.id)
        update((current) => {
          const chat = current.commentChats?.[key] ?? []
          if (chat.some((entry) => entry.text === carryNote(number))) return current
          return { ...current, commentChats: { ...current.commentChats, [key]: [...chat, { role: 'me', text: carryNote(number), at: new Date().toISOString() }] } }
        })
      } catch (failure) {
        setError(`Not moved to #${number}: ${message(failure)}`)
      } finally {
        setCarryingTo(null)
      }
    },
    [refKey, carryingTo, update],
  )

  const addComment = useCallback(
    (comment: NewComment) => {
      const pr = dataRef.current
      if (!pr || refusedWhenOver('nothing can be added to its review')) return
      update((current) => {
        const ready = withOpenCycle(current, pr.pr.headSha)
        const twin = openCycle(ready)?.comments.some(
          (queued) => queued.text.trim() === comment.text.trim() && queued.path === comment.path && queued.lineKey === comment.lineKey && queued.replyTo === comment.replyTo,
        )
        if (twin) {
          setError('You already wrote this here. It goes with your next Send review.')
          return current
        }
        const created: ReviewComment = { ...comment, id: ready.nextCommentId, createdAt: new Date().toISOString() }
        return {
          ...mapOpenCycle(ready, (cycle) => ({ ...cycle, comments: [...cycle.comments, created] })),
          nextCommentId: ready.nextCommentId + 1,
        }
      })
    },
    [update],
  )

  const carryOrder = useCallback(() => {
    const pr = dataRef.current
    if (pr) update((current) => withOpenCycle(current, pr.pr.headSha))
  }, [update])

  const queueOnComment = useCallback(
    (id: number, text: string) => {
      const thread = buildThreads(stateRef.current).find((candidate) => candidate.id === id)
      if (!thread) return
      addComment({
        sectionId: thread.sectionId,
        path: thread.path,
        lineKey: thread.lineKey,
        lineLabel: thread.lineLabel,
        excerpt: thread.excerpt,
        text,
        replyTo: id,
      })
    },
    [addComment],
  )

  const addSuggestion = useCallback(
    (about: string, at: string, text: string) => {
      const id = Number(about.slice(about.indexOf(':') + 1))
      if (about.startsWith(REPLY_KIND)) queueOnComment(id, text)
      else {
        const thread = stateRef.current.questions.find((candidate) => candidate.id === id)
        if (!thread) return
        addComment({ sectionId: thread.sectionId ?? null, path: thread.path || null, lineKey: thread.lineKey || null, lineLabel: thread.lineLabel, excerpt: thread.excerpt, text })
      }
      update((current) => withSuggestionAdded(current, about, at, text))
    },
    [addComment, queueOnComment, update],
  )

  const addToolNote = useCallback(
    (section: { id: string; title: string }, step: number, of: number, text: string) =>
      update((current) => ({
        ...current,
        toolNotes: [
          ...(current.toolNotes ?? []),
          {
            id: current.nextCommentId,
            cycle: current.cycles.length,
            sectionId: section.id,
            sectionTitle: section.title,
            step,
            of,
            text,
            createdAt: new Date().toISOString(),
          },
        ],
        nextCommentId: current.nextCommentId + 1,
      })),
    [update],
  )

  const editToolNote = useCallback(
    (id: number, text: string) =>
      update((current) => ({
        ...current,
        toolNotes: (current.toolNotes ?? []).map((note) => (note.id === id ? { ...note, text } : note)),
      })),
    [update],
  )

  const deleteToolNote = useCallback(
    (id: number) =>
      update((current) => ({ ...current, toolNotes: (current.toolNotes ?? []).filter((note) => note.id !== id) })),
    [update],
  )

  const markRepliesRead = useCallback(() => update(withRepliesRead), [update])

  const approve = useCallback(async () => {
    if (!refKey) return false
    try {
      const { sha, fingerprint } = await fetchFingerprint(refKey)
      update((current) => ({ ...current, approval: { sha, fingerprint, at: new Date().toISOString() } }))
      await saveQueue.current
      return true
    } catch (failure) {
      setError(`Not approved: ${message(failure)}`)
      return false
    }
  }, [refKey, update])

  const unapprove = useCallback(async () => {
    update((current) => ({ ...current, approval: null }))
    await saveQueue.current
  }, [update])

  const editComment = useCallback(
    (id: number, text: string) =>
      update((current) =>
        mapOpenCycle(current, (cycle) => ({
          ...cycle,
          comments: cycle.comments.map((comment) => (comment.id === id ? { ...comment, text } : comment)),
        })),
      ),
    [update],
  )

  const deleteComment = useCallback((id: number) => update((current) => withoutRequest(current, id)), [update])

  const stop = useCallback(() => {
    if (refKey) void stopClaudeRun(refKey).catch((failure: unknown) => setError(message(failure)))
  }, [refKey])

  const stoppedByUser = useRef<string | null>(null)
  const cancelKind = useCallback(
    (kind: string) => {
      const queued = queueRef.current.filter((job) => job.kind === kind)
      if (queued.length > 0) setQueue(queueRef.current.filter((job) => job.kind !== kind))
      if (run?.status !== 'running' || run.kind !== kind) return
      stoppedByUser.current = run.id
      stop()
    },
    [run, setQueue, stop],
  )
  const stopSide = side.stop
  const stopAnswer = useCallback(
    (about: string) => {
      const waited = queueRef.current.some((job) => job.kind === about)
      cancelKind(about)
      if (waited) update((current) => withAnswer(current, about, { text: STOPPED_BY_YOU, failed: true, at: new Date().toISOString() }))
      if (side.entries.some((entry) => entry.about === about && (entry.status === 'queued' || entry.status === 'running'))) void stopSide(about)
    },
    [cancelKind, update, side.entries, stopSide],
  )
  const removeMessage = useCallback((about: string, at: string) => update((current) => withoutUnanswered(current, about, at)), [update])
  const cancelExplain = useCallback((sectionId: string, path: string) => cancelKind(`${EXPLAIN_KIND}${explainKey(sectionId, path)}`), [cancelKind])
  const cancelFields = useCallback((sectionId: string) => cancelKind(`${FIELDS_KIND}${sectionId}`), [cancelKind])

  useEffect(() => {
    if (!run || run.status === 'running' || loadedFor !== refKey || !prFresh) return
    if (stateRef.current.handledRuns.includes(run.id)) return
    if (run.kind === 'order' && run.status === 'done' && headCheckedFor !== run.id) {
      if (headCheckStarted.current === run.id || !refKey) return
      headCheckStarted.current = run.id
      const key = refKey
      const giveUpAt = Math.max(Date.parse(run.finishedAt ?? '') + SERVER_APPLIES_WITHIN_MS, Date.now() + 1500)
      const readLog = () =>
        fetchOrderLog().then(({ entries }) => {
          orderLogRef.current = entries
          setOrderLog(entries)
          const orderedAt = entries.find((entry) => entry.id === run.id)?.headSha
          if (orderedAt && dataRef.current && dataRef.current.pr.headSha !== orderedAt) reload()
        })
      const waitForServer = async (): Promise<void> => {
        const latest = toReviewState((await fetchReview(key)).review)
        if (refKeyRef.current !== key) return
        if (latest.handledRuns.includes(run.id)) {
          if (pendingRef.current.length === 0) {
            revisionRef.current = latest.revision ?? 0
            stateRef.current = latest
            setState(latest)
          } else update((current) => current)
          const steps = latest.cycles[latest.cycles.length - 1]?.sections ?? []
          setSectionId((selected) => (steps.some((step) => step.id === selected) ? selected : (steps[0]?.id ?? null)))
          return
        }
        if (Date.now() > giveUpAt) return
        await new Promise((resolve) => window.setTimeout(resolve, SERVER_CHECK_EVERY_MS))
        return waitForServer()
      }
      void waitForServer()
        .then(readLog)
        .catch(() => undefined)
        .finally(() => setHeadCheckedFor(run.id))
      return
    }
    const applyOnce = (change: (current: ReviewState) => ReviewState) =>
      update((current) => (current.handledRuns.includes(run.id) ? current : change(current)))
    const result = run.result ?? ''
    const userStopped = stoppedByUser.current === run.id
    if (run.status === 'error' && !userStopped && queueRef.current.length > 0) setQueuePaused(result.slice(0, 300) || 'The last request failed.')
    const handled = (current: ReviewState): ReviewState => withRunHandled(current, run.id, run.status === 'done')
    if (run.kind.startsWith(ASK_KIND) || run.kind.startsWith(REPLY_KIND)) {
      applyOnce((current) => withAnswer(handled(current), run.kind, { text: result, failed: run.status === 'error', at: new Date().toISOString() }))
      return
    }
    const finishedAt = run.finishedAt ?? new Date().toISOString()
    const orderOutcome = {
      id: run.id,
      finishedAt,
      durationMs: Date.parse(finishedAt) - Date.parse(run.startedAt),
      toolCalls: run.events.filter((event) => event.t === 'tool').length,
    }
    if (run.status === 'error') {
      if (run.kind === 'order') recordOrder({ ...orderOutcome, status: 'error', error: result.slice(0, 300) })
      const sessionInUse = SESSION_IN_USE.test(result)
      const stoppedByYou = result === STOPPED_BY_YOU
      if (sessionInUse && run.kind === 'order' && !userStopped) {
        const asked = orderLogRef.current.find((entry) => entry.id === run.id)
        setOrderBlocked({ reason: asked?.reason || 'Prepared again', typesFirst: asked?.typesFirst ?? false, keep: orderModeOf(run.id)?.kind === 'place' })
      }
      // The state bar says it for a review, a message and the first order; the rest would fail without a word.
      const saidInBar = !answersInPlace(run.kind) && (run.kind !== 'order' || !stateRef.current.cycles[stateRef.current.cycles.length - 1]?.sections)
      if (!userStopped && !stoppedByYou && !sessionInUse && !saidInBar) setError(`Claude could not finish: ${result.slice(0, 400)}`)
      applyOnce((current) => (run.kind === 'review' ? failReview(current, run.id, result, finishedAt) : handled(current)))
      return
    }
    if (run.kind.startsWith(FIELDS_KIND) && run.status === 'done') {
      const key = run.kind.slice(FIELDS_KIND.length)
      try {
        const validIds = new Set((stateRef.current.cycles[stateRef.current.cycles.length - 1]?.sections ?? []).map((step) => step.id))
        const notes = parseFields(result, validIds)
        applyOnce((current) =>
          mapOpenCycle(handled(current), (cycle) => ({ ...cycle, fieldNotes: { ...cycle.fieldNotes, [key]: notes } })),
        )
      } catch (failure) {
        setError(message(failure))
        applyOnce(handled)
      }
      return
    }
    if (run.kind.startsWith(EXPLAIN_KIND)) {
      const key = run.kind.slice(EXPLAIN_KIND.length)
      if (userStopped) {
        applyOnce(handled)
        return
      }
      applyOnce((current) =>
        mapOpenCycle(handled(current), (cycle) => ({
          ...cycle,
          explanations: { ...cycle.explanations, [key]: result },
        })),
      )
      return
    }
    if (run.kind === 'chat') {
      applyOnce((current) => ({
        ...handled(current),
        chat: [...current.chat, { role: 'claude', text: result, at: new Date().toISOString() }],
      }))
      return
    }
    if (run.kind === 'order') {
      try {
        const mode = orderModeOf(run.id)
        const standing = stateRef.current.cycles[stateRef.current.cycles.length - 1]
        const kept = mode?.kind === 'place' && standing?.sections ? keptOrder(standing.sections, parsedRef.current, viewedRef.current, standing.lineKeys).plans : null
        const plans = kept ? mergePlacement(kept, result) : parsePlan(result)
        const { sections, placed } = applyOrder(plans, kept ? new Set(kept.map((plan) => plan.id)) : null, (current) => (current.handledRuns.includes(run.id) ? null : handled(current)))
        const findings = checkOrder(sections)
        recordOrder({
          ...orderOutcome,
          status: 'done',
          sections: sections.length,
          unsortedLines: Object.values(sections.find((candidate) => candidate.id === UNSORTED_ID)?.keys ?? {}).flat().length,
          findings,
          ...(placed > 0 ? { placedByApp: placed } : {}),
        })
        const asked = orderLogRef.current.find((entry) => entry.id === run.id)
        if (findings.length > 0 && mode === null && refKey && queueRef.current.length === 0) {
          awaitingStart.current = 'queued'
          void launch('order', repairPrompt(findings, asked?.typesFirst ?? false), undefined, 'repair').then((started) => {
            if (!started) {
              awaitingStart.current = null
              return
            }
            rememberOrderMode(started.id, { kind: 'repair', findings, first: plans })
            recordOrder({
              id: started.id,
              pr: refKey,
              cycle: asked?.cycle ?? stateRef.current.cycles.length,
              reason: `Repair: the app found ${findings.length} problem${findings.length === 1 ? '' : 's'} in the steps`,
              typesFirst: asked?.typesFirst ?? false,
              headSha: dataRef.current?.pr.headSha ?? '',
              sessionId: started.sessionId,
              pendingFiles: asked?.pendingFiles ?? 0,
              pendingLines: asked?.pendingLines ?? 0,
              startedAt: started.startedAt,
              status: 'running',
              mode: 'repair',
              stepsBefore: sections.length,
              findingsBefore: findings.length,
            })
          })
        }
      } catch (failure) {
        setError(message(failure))
        recordOrder({ ...orderOutcome, status: 'error', error: message(failure) })
        applyOnce(handled)
      }
      return
    }
    if (run.kind === 'review') {
      const finishedNow = run.finishedAt ?? new Date().toISOString()
      const finished = finishReview(stateRef.current, run.id, result, finishedNow, () => snapshotKeys(parsedRef.current))
      if (finished.parseError) setError(`${finished.parseError} Showing its full answer as the summary.`)
      applyOnce((current) => finishReview(current, run.id, result, finishedNow, () => snapshotKeys(parsedRef.current)).state)
      if (finished.outcome === 'blocked') return
      setAutoOrder({ from: dataRef.current, cycle: stateRef.current.cycles.length })
      reload()
      return
    }
    applyOnce(handled)
  }, [run, loadedFor, refKey, prFresh, headCheckedFor, update, viewedRef, reload, recordOrder])

  const cycle = useMemo(() => openCycle(state), [state])
  const threads = useMemo(() => buildThreads(state), [state])
  const replies = useMemo(
    () => repliesToRead(threads, state.cycles.filter((entry) => entry.finishedAt !== null).slice(-1)[0]?.number ?? null),
    [threads, state.cycles],
  )
  const sections = useMemo(
    () => (cycle ?? state.cycles[state.cycles.length - 1])?.sections?.filter((candidate) => candidate.kind !== 'orientation') ?? null,
    [cycle, state.cycles],
  )
  const section = useMemo(
    () => sections?.find((candidate) => candidate.id === sectionId) ?? sections?.[0] ?? null,
    [sections, sectionId],
  )

  return {
    state,
    cycle,
    sections,
    section,
    selectSection: setSectionId,
    carryToPr,
    carryingTo,
    orderBlocked,
    retryOrder,
    dismissOrderBlocked: () => setOrderBlocked(null),
    keepFirstOrder,
    run,
    loaded: refKey !== null && loadedFor === refKey,
    orderLog,
    busy: run?.status === 'running',
    targets,
    targetsLoading,
    error,
    clearError: () => setError(null),
    refreshTargets,
    startNewSession,
    startSession,
    startHere,
    worktreePath,
    chooseTarget,
    chooseForkedTarget,
    generateOrder,
    sendReview,
    held,
    holdChecking,
    holdCheckedAt: held?.checkedAt ?? null,
    cancelHold,
    sendChat,
    queue,
    unqueue,
    queuePaused,
    resumeQueue: () => setQueuePaused(null),
    clearQueue: () => {
      setQueue([])
      setQueuePaused(null)
    },
    closeOrder: (id: string) => recordOrder({ id, status: 'error', error: 'stopped: it is not known how it ended', finishedAt: new Date().toISOString() }),
    autoOrder,
    clearAutoOrder: () => setAutoOrder(null),
    lastCycle: state.cycles[state.cycles.length - 1] ?? null,
    threads,
    askOnComment,
    askAboutStep,
    askSession,
    sessionWanted,
    adoptNow,
    addSuggestion,
    side,
    queueOnComment,
    carryOrder,
    replies,
    replyingId: run?.status === 'running' && run.kind.startsWith(REPLY_KIND) ? Number(run.kind.slice(REPLY_KIND.length)) : null,
    explain,
    explainFields,
    cancelExplain,
    cancelFields,
    fieldsBusyFor: run?.status === 'running' && run.kind.startsWith(FIELDS_KIND) ? run.kind.slice(FIELDS_KIND.length) : null,
    ask,
    followUp,
    deleteThread,
    startingAskId,
    askFailure,
    startingNote,
    askingId: run?.status === 'running' && run.kind.startsWith(ASK_KIND) ? Number(run.kind.slice(ASK_KIND.length)) : null,
    explainingKey: run?.status === 'running' && run.kind.startsWith(EXPLAIN_KIND) ? run.kind.slice(EXPLAIN_KIND.length) : null,
    markRepliesRead,
    approve,
    unapprove,
    addToolNote,
    editToolNote,
    deleteToolNote,
    addComment,
    editComment,
    deleteComment,
    stop,
    stopAnswer,
    removeMessage,
  }
}

export type Review = ReturnType<typeof useReview>
