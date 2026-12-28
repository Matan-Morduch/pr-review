import { findingPlace, mergeFindings, productionUsesOf } from './lib/builderCheck'
import { ScreenFullIcon, ScreenNormalIcon, SidebarCollapseIcon, SidebarExpandIcon } from '@primer/octicons-react'
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { applyBuilderSkip, lastOrderEvent, placeNewLines, type PrData, undoEvent, saveViewed, type SkipFile } from './api'
import { useMergeQueue } from './lib/mergeQueue'
import { type Notice, StateBar } from './components/pr/StateBar'
import { useStripOpen } from './components/pr/useStripOpen'
import { startUpdateResolve, useReloadAfterUpdate, useStoppedUpdate, WhatHappened } from './components/pr/UpdateStopped'
import { MergeAnswer } from './components/pr/MergeAnswer'
import { SessionChip } from './components/pr/SessionChip'
import { ClaudeViews } from './components/pr/ClaudeViews'
import { ConversationKeys, type MoreItem, MoreMenu, PrTop } from './components/pr/PrTop'
import { TrackPr } from './components/pr/TrackPr'
import { DeployChip } from './deploy/DeployChip'
import { OrderHistory } from './components/OrderHistory'
import { prFactsOf } from './factory/prFacts'
import { FROM_FIRST_CHECK } from './factory/review/preReview'
import { usePreReview, usePreReviewNotice } from './factory/review/PreReviewNote'
import { fixNotice } from './factory/review/FixProgressBar'
import { NoPreviewTest, previewBugs, previewOffer, PreviewTestCard, usePreviewTest } from './factory/review/PreviewTestCard'
import { isOldTest, previewTabLabel } from './hub/autoPreview'
import { mergeStageOf } from './hub/previewTest'
import { StepTagLine } from './factory/review/StepTags'
import { useSteps } from './factory/review/useSteps'
import { fullScreenParts } from './lib/fullScreen'
import { useToastPlace } from './lib/useToastPlace'
import { type ClaudeView, crumbsOf, placeOf, placeParams, prPageTitle, type PrTab, savedTab } from './factory/prPlace'
import { unorderedText } from './factory/prWords'
import { stripOf } from './factory/prStrip'
import { type PrActionId, prState, walksInBar, whileAway } from './factory/prState'
import { STOPPED_BY_YOU } from './factory/runText'
import { Loading, Pill, Segmented, type Tone } from './factory/ui/kit'
import { recheckMachines, useMachineDown } from './lib/machinesDown'
import { useMachines } from './lib/machines'
import { readSeenRuns, rememberSeenRun } from './lib/seenRuns'
import { CHECKS_PROMPT } from './review/checksPrompt'
import { ActionButton } from './components/ActionButton'
import { TicketDialog } from './hub/TicketDialog'
import { ticketsOfPr } from './hub/hub'
import { cachedConversation, cachedPr, loadConversation, loadPr, rememberViewed, sameDiff, sameViewed } from './lib/prCache'
import { CollapseProvider } from './components/Collapse'
import { ConsoleTab } from './components/ConsoleTab'
import { Conversation } from './components/Conversation'
import { CyclesTab } from './components/CyclesTab'
import { type Peek, PeekSource } from './components/PeekSource'
import { type DragMode, type DrillClick, type DrillControl, FileDiff } from './components/FileDiff'
import { FileTree } from './components/FileTree'
import { FindBar } from './components/FindBar'
import { ExplainTab } from './components/ExplainTab'
import { useWalkthrough } from './review/useWalkthrough'
import { placeInQueue, QueueProvider, SideProvider } from './review/queue'
import { ThreadActionsProvider } from './review/threadActions'
import { type Verbs, VerbsProvider } from './review/verbs'
import { prLink } from './hub/hub'
import { SoloBar } from './factory/shell/SoloBar'
import { itemLink, placeLink } from './factory/shell/routes'
import { timeAgo } from './lib/time'
import { refreshHub, refreshHubWhenBehind, useHub } from './hub/useHub'
import { parentMergedOf } from './factory/restackWork'
import { startRestack, startedText } from './factory/item/restackStart'
import { ReviewSidebar } from './components/ReviewSidebar'
import { ClaudeReplies } from './components/ClaudeReplies'
import type { ReplyRow } from './review/threads'
import { SectionView } from './components/SectionView'
import {
  ancestorsOf,
  typeStepFor,
  scopeDiff,
  sectionProgress,
  shownKeysOf,
  declarationIndex,
  declarationOf,
  findUses,
  isTestPath,
  type SymbolUse,
  narrowTargets,
  useModeOf,
  symbolPattern,
  contextNumbersOf,
  isSourceKey,
  stepShowing,
} from './review/sections'
import { stepFile } from './review/stepDiff'
import { repairOvershot } from './review/orderCheck'
import { draftId, writeDraft } from './lib/drafts'
import { openPage } from './lib/pageHistory'
import { CarryProvider } from './review/carry'
import { ToOrchestratorProvider, useToOrchestratorFor } from './components/ToOrchestrator'
import type { CommentThread } from './review/threads'
import { useFileSources } from './components/useFileSources'
import { goReturnTypes, narrowByReceiver, receiverTypeOf } from './review/receiver'
import { coversFile, describeElsewhere, drillableNames, fieldNamesDeclaredIn, implementationLabel, implementationsOf, implementsNotes, interfaceLabel, namesDeclaredOutside, interfacesOf, relatedNamesAt, targetsOfUse, useAt, usesOfDeclaration, useTypeIndex, isTypeIndexedPath } from './review/typeIndex'
import { LazyFile } from './components/LazyFile'
import { treeOrder } from './lib/tree'
import { reviewProgress } from './factory/review/steps'
import { marksByPath, newAnswers, stepOfThread } from './review/answerMarks'
import { useSeenAnswers } from './review/seenAnswers'
import { AnswerDot } from './components/AnswerDot'
import { estimateFileHeight, shouldLazyLoad } from './lib/lazyFiles'
import { clickMatches, keyHint, keyPressed, useSettings } from './lib/settings'
import { formatDuration, median, useElapsed } from './lib/duration'
import { useDemo } from './components/pr/useDemo'
import { isTapInPickedLine, useTapLines } from './components/pr/tapLines'
import { OfferProvider } from './components/pr/useOffer'
import { changedLater, linesInNoStep, offerOf } from './factory/prOver'
import { type ReorderChoice, ReorderSheet } from './components/pr/ReorderSheet'
import { useTopic } from './lib/stream/useTopic'
import { prGithubTopic } from './lib/topics'
import { EXPLAIN_KIND, explainKey, FIELDS_KIND } from './review/types'
import { skipNotice } from './components/skipNotice'
import { useReview } from './review/useReview'
import { openMove, resumeRun } from './factory/move/openMove'
import { type DiffLine, type ParsedDiff, parsePatch } from './lib/diff'
import { formatPrRef } from './lib/prRef'
import type { TimelineItem } from './lib/timeline'
import {
  fromWire,
  autoViewedKeys,
  changeKeys,
  progressOf,
  setViewed,
  toWire,
  type ViewedState,
  viewedOf,
} from './lib/viewed'

type Tab = PrTab
type FilesMode = 'files' | 'review'

interface Drag {
  path: string
  anchor: number
  head: number
  mode: DragMode
}

interface PickItem {
  label: string
  sub: string
  code?: string
  sectionId?: string
  line?: { path: string; key: string }
  peek?: { path: string; line: number }
}

interface PickMenu {
  x: number
  y: number
  title: string
  groups: { heading: string | null; items: PickItem[] }[]
}

interface Toast {
  id: number
  message: string
  undo?: () => unknown
  stays?: true
}

const STICKY_TOP = 152
const NARROW_STICKY_TOP = 48
// The list of steps is above the code here, not beside it (see pr.css).
const isNarrow = () => window.innerWidth <= 1000
const tabsStick = () => window.innerWidth > 800

const DEFAULT_ORDER_MS = 6 * 60 * 1000
const NO_NAMES: ReadonlySet<string> = new Set()
const ANY_IDENTIFIER = /\b([A-Za-z_]\w*)\b/g
const MAX_STEP_HISTORY = 100
const ASK_CONTEXT_LINES = 10
const MAX_UNDO = 50
const TOAST_MS = 6000

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`
const query = () => new URLSearchParams(window.location.search)
const SKIP_DISMISSED_KEY = 'pr-review.skip-dismissed'

const skipDismissed = (): string[] => {
  try {
    const stored: unknown = JSON.parse(window.localStorage.getItem(SKIP_DISMISSED_KEY) ?? '[]')
    return Array.isArray(stored) ? stored.filter((entry): entry is string => typeof entry === 'string') : []
  } catch {
    return []
  }
}

const rememberSkipDismissed = (pr: string) => {
  try {
    window.localStorage.setItem(SKIP_DISMISSED_KEY, JSON.stringify([...skipDismissed().filter((entry) => entry !== pr).slice(-199), pr]))
  } catch {
    return
  }
}

const withAutoViewed = (state: ViewedState, auto: Record<string, string[]> | undefined): ViewedState =>
  Object.entries(auto ?? {}).reduce((next, [path, keys]) => (keys.every((key) => viewedOf(next, path).has(key)) ? next : setViewed(next, path, keys, true)), state)

const FULL_SCREEN_KEY = 'pr-review.full-screen'

const storedFullScreen = (): boolean => {
  try {
    return window.sessionStorage.getItem(FULL_SCREEN_KEY) === '1'
  } catch {
    return false
  }
}

const rememberFullScreen = (wanted: boolean) => {
  try {
    if (wanted) window.sessionStorage.setItem(FULL_SCREEN_KEY, '1')
    else window.sessionStorage.removeItem(FULL_SCREEN_KEY)
  } catch {
    return
  }
}

const initialInput = () => query().get('pr') ?? ''
const LAST_TAB_KEY = 'pr-review.last-tab'
const LAST_TAB_PRS = 200

const readLastTabs = (): Record<string, string> => {
  try {
    const stored: unknown = JSON.parse(window.localStorage.getItem(LAST_TAB_KEY) ?? '{}')
    return typeof stored === 'object' && stored !== null ? (stored as Record<string, string>) : {}
  } catch {
    return {}
  }
}

const lastPlace = (pr: string) => placeOf(new URLSearchParams(), readLastTabs()[pr] ?? null)

const rememberTab = (pr: string, tab: string) => {
  const { [pr]: _previous, ...others } = readLastTabs()
  const kept = Object.entries(others).slice(-(LAST_TAB_PRS - 1))
  try {
    window.localStorage.setItem(LAST_TAB_KEY, JSON.stringify(Object.fromEntries([...kept, [pr, tab]])))
  } catch {
    return
  }
}

const STEP_HISTORY_KEY = 'pr-review.step-history'
const STEP_HISTORY_REVIEWS = 20

interface StepLine {
  path: string
  key: string
}

interface StepHistory {
  entries: { id: string; drilled: boolean; line?: StepLine }[]
  cursor: number
}

const stepLineOf = (line: unknown): StepLine | null => {
  const candidate = line as Partial<StepLine> | null | undefined
  return candidate && typeof candidate.path === 'string' && typeof candidate.key === 'string' ? { path: candidate.path, key: candidate.key } : null
}

const leavingFrom = (history: StepHistory, origin: StepLine | null): StepHistory['entries'] =>
  history.entries.slice(0, history.cursor + 1).map((entry, position) => (origin && position === history.cursor ? { ...entry, line: origin } : entry))

const EMPTY_STEP_HISTORY: StepHistory = { entries: [], cursor: -1 }

const FILES_VIEW = 'Files view'
const FILES_HISTORY_KEY = 'pr-review.files-history'

interface FilesHistory {
  entries: StepLine[]
  cursor: number
}

const EMPTY_FILES_HISTORY: FilesHistory = { entries: [], cursor: -1 }

const readFilesHistories = (): Record<string, FilesHistory> => {
  try {
    const stored: unknown = JSON.parse(window.localStorage.getItem(FILES_HISTORY_KEY) ?? '{}')
    return typeof stored === 'object' && stored !== null ? (stored as Record<string, FilesHistory>) : {}
  } catch {
    return {}
  }
}

const storedFilesHistory = (pr: string): FilesHistory => {
  const stored = readFilesHistories()[pr] as Partial<FilesHistory> | undefined
  const entries = Array.isArray(stored?.entries) ? stored.entries.map(stepLineOf).filter((line) => line !== null) : []
  const cursor = typeof stored?.cursor === 'number' ? Math.min(Math.max(stored.cursor, -1), entries.length - 1) : entries.length - 1
  return { entries, cursor }
}

const rememberFilesHistory = (pr: string, history: FilesHistory) => {
  const { [pr]: _previous, ...others } = readFilesHistories()
  const kept = Object.entries(others).slice(-(STEP_HISTORY_REVIEWS - 1))
  try {
    window.localStorage.setItem(FILES_HISTORY_KEY, JSON.stringify(Object.fromEntries([...kept, [pr, history]])))
  } catch {
    return
  }
}

const sameLine = (a: StepLine | undefined, b: StepLine) => a !== undefined && a.path === b.path && a.key === b.key

const readStepHistories = (): Record<string, StepHistory> => {
  try {
    const stored: unknown = JSON.parse(window.localStorage.getItem(STEP_HISTORY_KEY) ?? '{}')
    return typeof stored === 'object' && stored !== null ? (stored as Record<string, StepHistory>) : {}
  } catch {
    return {}
  }
}

const storedStepHistory = (reviewKey: string): StepHistory => {
  const stored = readStepHistories()[reviewKey]
  const valid =
    stored &&
    Array.isArray(stored.entries) &&
    stored.entries.every((entry) => typeof entry?.id === 'string' && typeof entry.drilled === 'boolean') &&
    Number.isInteger(stored.cursor) &&
    stored.cursor >= -1 &&
    stored.cursor < stored.entries.length
  return valid ? stored : EMPTY_STEP_HISTORY
}

const rememberStepHistory = (reviewKey: string, history: StepHistory) => {
  const { [reviewKey]: _previous, ...others } = readStepHistories()
  const kept = Object.entries(others).slice(-(STEP_HISTORY_REVIEWS - 1))
  try {
    window.localStorage.setItem(STEP_HISTORY_KEY, JSON.stringify(Object.fromEntries([...kept, [reviewKey, history]])))
  } catch {
    return
  }
}

const initialPlace = () => placeOf(query(), readLastTabs()[initialInput()] ?? null)
const initialStep = (): number | null => {
  const step = Number(query().get('step'))
  return Number.isInteger(step) && step > 0 ? step : null
}

const SIDEBAR_KEY = 'pr-review.sidebar-collapsed'
const readSidebarCollapsed = () => {
  try {
    const stored = window.localStorage.getItem(SIDEBAR_KEY)
    return stored === null ? isNarrow() : stored === '1'
  } catch {
    return false
  }
}
const rememberSidebarCollapsed = (collapsed: boolean) => {
  try {
    window.localStorage.setItem(SIDEBAR_KEY, collapsed ? '1' : '0')
  } catch {
    return
  }
}

const writeUrl = (pr: string, tab: Tab, claude: ClaudeView, changes: FilesMode, step: number | null) =>
  window.history.replaceState(window.history.state, '', `?${placeParams(pr, { tab, claude, changes }, step)}`)

const scrollToStepTop = () => {
  const main = document.querySelector<HTMLElement>('.layout main')
  const stickyTop = document.querySelector('.app-focus') ? 0 : tabsStick() ? STICKY_TOP : NARROW_STICKY_TOP
  if (main) window.scrollTo(0, main.getBoundingClientRect().top + window.scrollY - stickyTop)
}

export const App = () => {
  const [tab, setTab] = useState<Tab>(() => initialPlace().tab)
  const [claudeView, setClaudeView] = useState<ClaudeView>(() => initialPlace().claude)
  const [data, setData] = useState<PrData | null>(() => cachedPr(initialInput()))
  const [timeline, setTimeline] = useState<TimelineItem[] | null>(() => cachedConversation(initialInput()))
  const [timelineError, setTimelineError] = useState<string | null>(null)
  const [viewed, setViewedState] = useState<ViewedState>(() => {
    const cached = cachedPr(initialInput())
    return cached ? fromWire(cached.viewed) : {}
  })
  const [loading, setLoading] = useState(false)
  const [skipPending, setSkipPending] = useState<{ pr: string; files: SkipFile[] }>({ pr: '', files: [] })
  const [skipHidden, setSkipHidden] = useState(skipDismissed)
  const [refreshing, setRefreshing] = useState(false)
  const [loads, setLoads] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [collapseOverrides, setCollapseOverrides] = useState<Record<string, boolean>>({})
  const [drag, setDrag] = useState<Drag | null>(null)
  const [toast, setToast] = useState<Toast | null>(null)
  const toastBox = useToastPlace(toast)
  const [filesMode, setFilesMode] = useState<FilesMode>(() => initialPlace().changes)
  const [sidebarCollapsed, setSidebarCollapsed] = useState(readSidebarCollapsed)
  const pendingStep = useRef<number | null>(initialStep())
  const positionedFor = useRef<string | null>(null)
  const [focusWanted, setFocusWanted] = useState(storedFullScreen)
  useEffect(() => rememberFullScreen(focusWanted), [focusWanted])
  const [sessionOpen, setSessionOpen] = useState(false)
  const [moreOpen, setMoreOpen] = useStripOpen(initialInput())
  const [answeringMerge, setAnsweringMerge] = useState(false)
  const [seenRuns, setSeenRuns] = useState(readSeenRuns)
  const [askingReason, setAskingReason] = useState(false)
  const stepHistory = useRef<StepHistory>(EMPTY_STEP_HISTORY)
  const arrivingByDrill = useRef(false)
  const arrivingAtLine = useRef<StepLine | null>(null)
  const drillOrigin = useRef<StepLine | null>(null)
  const skipHistoryOnce = useRef(false)
  const [, setHistoryVersion] = useState(0)
  const { settings } = useSettings()

  const viewedRef = useRef<ViewedState>({})
  const dataRef = useRef<PrData | null>(null)
  const dragRef = useRef<Drag | null>(null)
  const undoStack = useRef<ViewedState[]>([])
  const saveQueue = useRef<Promise<unknown>>(Promise.resolve())
  const loadSeq = useRef(0)
  const loadingRef = useRef(false)
  const tabRef = useRef(tab)
  const beforeClaude = useRef<Tab>('changes')
  const scrollByTab = useRef<Record<Tab, number>>({ changes: 0, claude: 0, github: 0, walkthrough: 0, preview: 0 })
  const scopedRef = useRef<ReadonlyMap<string, ParsedDiff> | null>(null)

  const parsed = useMemo(() => {
    const byPath = new Map<string, ParsedDiff>()
    for (const file of data?.files ?? []) byPath.set(file.path, parsePatch(file.patch ?? ''))
    return byPath
  }, [data])
  const parsedRef = useRef(parsed)
  parsedRef.current = parsed

  const load = useCallback(async (ref: string) => {
    if (!ref.trim()) return
    const seq = ++loadSeq.current
    dragRef.current = null
    setDrag(null)
    setError(null)
    const show = (loaded: PrData, state: ViewedState) => {
      const canonical = formatPrRef(loaded.ref)
      const samePr = dataRef.current !== null && formatPrRef(dataRef.current.ref) === canonical
      if (dataRef.current !== null && !samePr) {
        const last = lastPlace(canonical)
        tabRef.current = last.tab
        setTab(last.tab)
        setClaudeView(last.claude)
      }
      dataRef.current = loaded
      viewedRef.current = state
      undoStack.current = []
      setData(loaded)
      setViewedState(state)
      setCollapseOverrides({})
      setToast(null)
      if (!samePr) setTimeline(cachedConversation(canonical))
      setTimelineError(null)
      document.title = prPageTitle(loaded.pr.title, loaded.ref.number)
    }
    const cached = cachedPr(ref)
    const cachedState = cached ? fromWire(cached.viewed) : null
    if (cached && cachedState) show(cached, cachedState)
    loadingRef.current = !cached
    setLoading(!cached)
    setRefreshing(Boolean(cached))
    try {
      await saveQueue.current
      const loaded = await loadPr(ref)
      if (seq !== loadSeq.current) return
      setLoads((count) => count + 1)
      const untouched = cachedState !== null && viewedRef.current === cachedState
      if (!cached) show(loaded, fromWire(loaded.viewed))
      else if (!sameDiff(cached, loaded)) show(loaded, untouched ? fromWire(loaded.viewed) : withAutoViewed(viewedRef.current, loaded.autoViewed))
      else if (untouched && !sameViewed(cached.viewed, loaded.viewed)) {
        const state = fromWire(loaded.viewed)
        viewedRef.current = state
        setViewedState(state)
      } else if (!untouched) {
        const state = withAutoViewed(viewedRef.current, loaded.autoViewed)
        if (state !== viewedRef.current) {
          viewedRef.current = state
          setViewedState(state)
        }
      }
      setSkipPending({ pr: formatPrRef(loaded.ref), files: loaded.skipPending ?? [] })
      const canonical = formatPrRef(loaded.ref)
      loadConversation(canonical)
        .then((items) => {
          if (seq === loadSeq.current) setTimeline(items)
        })
        .catch((failure: unknown) => {
          if (seq === loadSeq.current) setTimelineError(failure instanceof Error ? failure.message : String(failure))
        })
    } catch (failure) {
      if (seq === loadSeq.current) setError(failure instanceof Error ? failure.message : String(failure))
    } finally {
      if (seq === loadSeq.current) {
        loadingRef.current = false
        setLoading(false)
        setRefreshing(false)
      }
    }
  }, [])

  useEffect(() => {
    void load(initialInput())
  }, [load])

  const undoRef = useRef<() => unknown>(() => undefined)
  const commit = useCallback((next: ViewedState, message: string, recordUndo: boolean) => {
    const current = dataRef.current
    if (!current) return
    if (recordUndo) undoStack.current = [...undoStack.current.slice(-MAX_UNDO + 1), viewedRef.current]
    viewedRef.current = next
    setViewedState(next)
    setToast({ id: Date.now(), message, ...(undoStack.current.length > 0 ? { undo: () => undoRef.current() } : {}) })
    const ref = formatPrRef(current.ref)
    const wire = toWire(next)
    rememberViewed(ref, wire)
    saveQueue.current = saveQueue.current
      .then(() => saveViewed(ref, wire))
      .then(() => setSaveError(null))
      .catch((failure: unknown) => setSaveError(failure instanceof Error ? failure.message : String(failure)))
  }, [])

  const mark = useCallback(
    (path: string, keys: string[], isViewed: boolean) => {
      if (loadingRef.current) return
      const changed = keys.filter((key) => !isSourceKey(key) && viewedOf(viewedRef.current, path).has(key) !== isViewed)
      if (changed.length === 0) return
      setCollapseOverrides(({ [path]: _dropped, ...rest }) => rest)
      const marked = setViewed(viewedRef.current, path, changed, isViewed)
      const diff = parsedRef.current.get(path)
      const rest = isViewed && diff ? autoViewedKeys(diff, viewedOf(marked, path), new Set(changed)) : []
      const next = setViewed(marked, path, rest, true)
      const { done, total } = progressOf(diff?.lines ?? [], viewedOf(next, path))
      const touched = new Set([...changed, ...rest])
      const count = changeKeys(diff?.lines ?? []).filter((key) => touched.has(key)).length
      const verb = isViewed ? 'Marked' : 'Unmarked'
      const what = count === 0 ? 'context' : `${count} line${count === 1 ? '' : 's'}`
      const fileDone = rest.length > 0 && done === total ? ' · all changes seen, file marked viewed' : ''
      commit(next, `${verb} ${what}${isViewed ? ' as viewed' : ''}${fileDone}`, true)
    },
    [commit],
  )

  const undo = useCallback(() => {
    const previous = undoStack.current.pop()
    if (previous) commit(previous, 'Undone', false)
  }, [commit])
  undoRef.current = undo

  const startDrag = useCallback((path: string, idx: number, mode: DragMode) => {
    if (loadingRef.current) return
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
    dragRef.current = { path, anchor: idx, head: idx, mode }
    setDrag(dragRef.current)
  }, [])

  useEffect(() => {
    const finishDrag = () => {
      const current = dragRef.current
      if (!current) return
      dragRef.current = null
      setDrag(null)
      const from = Math.min(current.anchor, current.head)
      const to = Math.max(current.anchor, current.head)
      const source = scopedRef.current?.get(current.path) ?? parsedRef.current.get(current.path)
      const lines = source?.lines.filter((line) => line.idx >= from && line.idx <= to) ?? []
      mark(
        current.path,
        lines.map((line) => line.key),
        current.mode === 'view',
      )
    }
    const extendDrag = (event: MouseEvent) => {
      const current = dragRef.current
      if (!current || !(event.target instanceof Element)) return
      const row = event.target.closest<HTMLElement>('.diff-row[data-idx]')
      if (!row || row.dataset.again !== undefined || row.closest<HTMLElement>('[data-path]')?.dataset.path !== current.path) return
      const head = Number(row.dataset.idx)
      if (head === current.head) return
      dragRef.current = { ...current, head }
      setDrag(dragRef.current)
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (!keyPressed('undoViewed', event, 'never')) return
      event.preventDefault()
      undo()
    }
    window.addEventListener('mouseup', finishDrag)
    window.addEventListener('mousemove', extendDrag)
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('mouseup', finishDrag)
      window.removeEventListener('mousemove', extendDrag)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [mark, undo])

  useEffect(() => {
    if (!toast) return
    const timer = window.setTimeout(() => setToast(null), toast.stays ? TOAST_MS * 3 : TOAST_MS)
    return () => window.clearTimeout(timer)
  }, [toast])

  const toggleCollapse = useCallback(
    (path: string, collapsed: boolean) => setCollapseOverrides((current) => ({ ...current, [path]: collapsed })),
    [],
  )

  const selectFile = useCallback(
    (index: number) => document.getElementById(`file-${index}`)?.scrollIntoView({ block: 'start' }),
    [],
  )

  const switchTab = (next: Tab, view?: ClaudeView) => {
    if (view) setClaudeView(view)
    if (next === tabRef.current) return
    scrollByTab.current[tabRef.current] = window.scrollY
    if (tabRef.current !== 'claude') beforeClaude.current = tabRef.current
    tabRef.current = next
    setTab(next)
    window.requestAnimationFrame(() => window.scrollTo(0, scrollByTab.current[next]))
  }

  const progress = useMemo(
    () =>
      (data?.files ?? []).map((file) => progressOf(parsed.get(file.path)?.lines ?? [], viewedOf(viewed, file.path))),
    [data, parsed, viewed],
  )
  const totalLines = progress.reduce((sum, item) => sum + item.total, 0)
  const doneLines = progress.reduce((sum, item) => sum + item.done, 0)

  const reloadCurrent = useCallback(() => {
    if (dataRef.current) void load(formatPrRef(dataRef.current.ref))
  }, [load])
  const stackedBranchesRef = useRef<string[]>([])
  const typesFirstRef = useRef(settings.typesFirst)
  typesFirstRef.current = settings.typesFirst
  const review = useReview({ data, parsed, viewedRef, reload: reloadCurrent, prFresh: !loading && !refreshing, stackedBranchesRef, typesFirstRef })
  const walkthrough = useWalkthrough(data, tab === 'walkthrough')
  const { sections, addComment } = review
  const offer = useMemo(() => offerOf(data?.pr.state), [data?.pr.state])
  const later = useMemo(() => changedLater(offer, sections, parsed), [offer, sections, parsed])
  const section = filesMode === 'review' ? review.section : null
  const preReview = usePreReview(data ? formatPrRef(data.ref) : null)
  const previewTest = usePreviewTest(data ? formatPrRef(data.ref) : null)
  // A fix pushed a commit the page has not seen: read the PR again, so Merge approves the commit that was tested.
  const previewSha = previewTest.view?.test?.testedSha ?? null
  const pageSha = data?.pr.headSha ?? null
  useEffect(() => {
    if (previewSha && pageSha && previewSha !== pageSha) reloadCurrent()
  }, [previewSha, pageSha, reloadCurrent])
  const steps = useSteps({ refKey: data ? formatPrRef(data.ref) : null, cycle: review.cycle, sections, parsed, viewed })
  const readProgress = reviewProgress(progress, steps.count)
  const seenAnswers = useSeenAnswers()
  const newAnswerList = useMemo(() => newAnswers(review.state.questions, sections ?? [], seenAnswers), [review.state.questions, sections, seenAnswers])
  const answersByPath = useMemo(() => marksByPath(review.state.questions, seenAnswers), [review.state.questions, seenAnswers])
  const sectionPosition = section && sections ? sections.findIndex((candidate) => candidate.id === section.id) : -1
  // Folded steps, and steps that a merged PR has no lines of any more, are not walked, unless you are inside one.
  const isPassedBy = useCallback((id: string) => steps.isFolded(id) || later.has(id), [steps.isFolded, later])
  const walked = useMemo(() => (section && isPassedBy(section.id) ? (sections ?? []) : (sections ?? []).filter((candidate) => !isPassedBy(candidate.id))), [sections, section, isPassedBy])
  const walkPosition = section ? walked.findIndex((candidate) => candidate.id === section.id) : -1
  const stepsDone = useMemo(
    () =>
      walked.filter((candidate) => {
        const progress = sectionProgress(candidate, parsed, viewed)
        return progress.done === progress.total
      }).length,
    [walked, parsed, viewed],
  )

  const repoFiles = useMemo(() => {
    const files = data?.files ?? []
    return {
      paths: new Set(files.map((file) => file.path)),
      open: (path: string) => {
        const index = files.findIndex((file) => file.path === path)
        if (index < 0) return
        setFilesMode('files')
        window.requestAnimationFrame(() => selectFile(index))
      },
    }
  }, [data, selectFile])
  const fileSourceRef = useMemo(
    () => (data ? { ref: formatPrRef(data.ref), sha: data.pr.headSha } : undefined),
    [data],
  )
  const contextNumbers = useMemo(() => (section ? contextNumbersOf(section) : null), [section])
  const contextSourcePaths = useMemo(
    () =>
      [...(contextNumbers ?? [])]
        .filter(([path, numbers]) => {
          const inDiff = new Set(parsed.get(path)?.lines.map((line) => line.newNo))
          return [...numbers].some((newNo) => !inDiff.has(newNo))
        })
        .map(([path]) => path),
    [contextNumbers, parsed],
  )
  const contextSources = useFileSources(fileSourceRef, contextSourcePaths)
  const stepFiles = useMemo(() => {
    if (!section) return null
    const keysByPath = shownKeysOf(section)
    const paths = new Set([...Object.keys(keysByPath), ...(contextNumbers?.keys() ?? [])])
    return new Map(
      [...paths].flatMap((path) => {
        const diff = parsed.get(path)
        const keys = keysByPath[path]
        if (!diff && !contextNumbers?.has(path)) return []
        const built = stepFile(diff, keys ?? [], contextNumbers?.get(path), contextSources.get(path)?.lines ?? null)
        return keys || built.diff.lines.length > 0 ? [[path, built] as const] : []
      }),
    )
  }, [section, parsed, contextNumbers, contextSources])
  const scoped = useMemo(() => (stepFiles ? new Map([...stepFiles].map(([path, built]) => [path, built.diff] as const)) : null), [stepFiles])
  scopedRef.current = scoped
  const sectionIdRef = useRef<string | null>(null)
  sectionIdRef.current = section?.id ?? null

  const sectionProgressOf = useCallback(
    (id: string) => {
      const found = sections?.find((candidate) => candidate.id === id)
      return found ? sectionProgress(found, parsed, viewed) : { done: 0, total: 0 }
    },
    [sections, parsed, viewed],
  )

  const firstUnviewedSection = useCallback(
    () =>
      sections?.find((candidate) => {
        const { done, total } = sectionProgress(candidate, parsedRef.current, viewedRef.current)
        return done < total && !steps.isFolded(candidate.id)
      }) ?? null,
    [sections, steps.isFolded],
  )

  const enterReview = () => {
    setFilesMode('review')
    const target = firstUnviewedSection()
    if (target) review.selectSection(target.id)
  }

  const toggleSidebar = () =>
    setSidebarCollapsed((collapsed) => {
      rememberSidebarCollapsed(!collapsed)
      return !collapsed
    })

  useEffect(() => {
    if (tab !== 'changes') return
    const onKey = (event: KeyboardEvent) => {
      if (!keyPressed('sidebar', event) || document.querySelector('.menu-backdrop, .dialog-backdrop, .app-focus:not(.app-focus-changes)')) return
      event.preventDefault()
      setSidebarCollapsed((collapsed) => {
        rememberSidebarCollapsed(!collapsed)
        return !collapsed
      })
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [tab])

  const reviewKey = data && sections ? `${formatPrRef(data.ref)}#${(review.cycle ?? review.lastCycle)?.number ?? 0}` : null
  useEffect(() => {
    if (!reviewKey || !sections || positionedFor.current === reviewKey) return
    const isFirstPositioning = positionedFor.current === null
    positionedFor.current = reviewKey
    const fromUrl = isFirstPositioning && pendingStep.current !== null ? sections[pendingStep.current - 1] : undefined
    pendingStep.current = null
    const target = fromUrl ?? (isFirstPositioning ? (firstUnviewedSection() ?? (later.size > 0 ? sections.find((candidate) => !isPassedBy(candidate.id)) : null)) : null)
    if (target && target.id !== review.section?.id) {
      skipHistoryOnce.current = true
      review.selectSection(target.id)
    }
  }, [reviewKey, sections, firstUnviewedSection, review.selectSection, review.section, later, isPassedBy])

  useEffect(() => {
    if (!data) return
    const stillLoadingStep = pendingStep.current !== null
    const step = stillLoadingStep ? pendingStep.current : sectionPosition >= 0 ? sectionPosition + 1 : null
    writeUrl(formatPrRef(data.ref), tab, claudeView, filesMode, step)
    rememberTab(formatPrRef(data.ref), savedTab({ tab, claude: claudeView }))
  }, [data, tab, claudeView, filesMode, sectionPosition])

  const stepSection = useCallback(
    (delta: number) => {
      const target = walked[walkPosition + delta]
      if (!target) return
      review.selectSection(target.id)
      scrollToStepTop()
    },
    [walked, walkPosition, review.selectSection],
  )

  const scrollToLayout = scrollToStepTop

  const symbols = useMemo(
    () => (sections ? declarationIndex(sections, parsed) : null),
    [sections, parsed],
  )
  useEffect(() => {
    const sync = (event: KeyboardEvent | MouseEvent) =>
      document.body.classList.toggle(
        'meta-held',
        clickMatches(settings.drillKey, event) || clickMatches(settings.usesKey, event),
      )
    const clear = () => document.body.classList.remove('meta-held')
    window.addEventListener('keydown', sync)
    window.addEventListener('keyup', sync)
    window.addEventListener('mousemove', sync)
    window.addEventListener('blur', clear)
    return () => {
      clear()
      window.removeEventListener('keydown', sync)
      window.removeEventListener('keyup', sync)
      window.removeEventListener('mousemove', sync)
      window.removeEventListener('blur', clear)
    }
  }, [settings.drillKey, settings.usesKey])

  const typeFacts = useMemo(() => {
    const signatures = new Map<string, string>()
    const types = new Set<string>()
    for (const diff of parsed.values()) {
      for (const line of diff.lines) {
        if (line.kind === 'del') continue
        const declared = declarationOf(line.text)
        if (declared?.kind === 'function' && !signatures.has(declared.name)) signatures.set(declared.name, line.text)
        if (declared?.kind === 'type') types.add(declared.name)
      }
    }
    return {
      returnsOf: (name: string) => (signatures.has(name) ? goReturnTypes(signatures.get(name) ?? '') : null),
      isType: (name: string) => types.has(name),
    }
  }, [parsed])
  const indexWorktree = review.state.target?.worktree ?? null
  const indexWanted = useMemo(() => {
    if (!data || !indexWorktree) return null
    const files = [...parsed.keys()].filter(isTypeIndexedPath).sort()
    return files.length > 0 ? { ref: formatPrRef(data.ref), worktree: indexWorktree, headSha: data.pr.headSha, files } : null
  }, [data, indexWorktree, parsed])
  const typeIndexState = useTypeIndex(indexWanted)
  const builderProblems = useMemo(() => {
    if (!data?.builderChecks) return []
    const addedLines = (path: string) => new Set((parsed.get(path)?.lines ?? []).filter((line) => line.kind === 'add' && line.newNo !== null).map((line) => line.newNo as number))
    const typed = typeIndexState.index ? productionUsesOf([...typeIndexState.index.byLine.values()].flat(), addedLines) : []
    return mergeFindings(data.builderFindings ?? [], typed)
  }, [data, parsed, typeIndexState.index])
  const typeIndex = typeIndexState.index
  const fieldNames = useMemo(
    () => (typeIndex ? fieldNamesDeclaredIn(typeIndex, () => true) : []),
    [typeIndex],
  )
  const drillable = useMemo(() => (typeIndex ? drillableNames(typeIndex, () => true) : null), [typeIndex])
  const methodNotes = useMemo(() => (typeIndex ? implementsNotes(typeIndex) : null), [typeIndex])
  const reviewSteps = filesMode === 'review' ? sections : null
  const outsideNames = useMemo(() => {
    if (!typeIndex) return null
    const inReview = new Set<string>()
    for (const [path, diff] of parsed) {
      const ordered = reviewSteps ? new Set(reviewSteps.flatMap((step) => step.keys[path] ?? [])) : null
      for (const line of diff.lines) {
        if (line.kind === 'del' || line.newNo === null) continue
        if (ordered ? ordered.has(line.key) : line.kind === 'add') inReview.add(`${path}|${line.newNo}`)
      }
    }
    return namesDeclaredOutside(typeIndex, (file, line) => inReview.has(`${file}|${line}`))
  }, [typeIndex, parsed, reviewSteps])
  const [peek, setPeek] = useState<Peek | null>(null)
  const [drillMenu, setDrillMenu] = useState<PickMenu | null>(null)
  const [flash, setFlash] = useState<{ path: string; key: string; nonce: number } | null>(null)
  const drillTo = (from: string, target: string, line?: { path: string; key: string }) => {
    setDrillMenu(null)
    if (line) setFlash({ ...line, nonce: Date.now() })
    const history = stepHistory.current
    const left = leavingFrom(history, drillOrigin.current)
    drillOrigin.current = null
    if (from === target) {
      if (!line || history.entries[history.cursor]?.id !== target) return
      const entries = [...left, { id: target, drilled: true, line }].slice(-MAX_STEP_HISTORY)
      stepHistory.current = { entries, cursor: entries.length - 1 }
      if (reviewKey) rememberStepHistory(reviewKey, stepHistory.current)
      return setHistoryVersion((version) => version + 1)
    }
    stepHistory.current = { ...history, entries: [...left, ...history.entries.slice(history.cursor + 1)] }
    arrivingAtLine.current = line ?? null
    arrivingByDrill.current = true
    review.selectSection(target)
    scrollToLayout()
  }
  const sectionIdNow = section?.id ?? null
  const filesKey = data ? formatPrRef(data.ref) : null
  const filesHistory = useRef<FilesHistory>(EMPTY_FILES_HISTORY)
  useEffect(() => {
    filesHistory.current = filesKey ? storedFilesHistory(filesKey) : EMPTY_FILES_HISTORY
  }, [filesKey])
  const jumpInFiles = (line: StepLine) => {
    setDrillMenu(null)
    setFlash({ ...line, nonce: Date.now() })
    const history = filesHistory.current
    const origin = drillOrigin.current
    drillOrigin.current = null
    const before = history.entries.slice(0, history.cursor + 1)
    const left = origin && !sameLine(before[before.length - 1], origin) ? [...before, origin] : before
    const entries = (sameLine(left[left.length - 1], line) ? left : [...left, line]).slice(-MAX_STEP_HISTORY)
    filesHistory.current = { entries, cursor: entries.length - 1 }
    if (filesKey) rememberFilesHistory(filesKey, filesHistory.current)
  }
  const travelInFiles = (delta: -1 | 1) => {
    const history = filesHistory.current
    const entry = history.entries[history.cursor + delta]
    if (!entry) return
    filesHistory.current = { ...history, cursor: history.cursor + delta }
    if (filesKey) rememberFilesHistory(filesKey, filesHistory.current)
    setFlash({ ...entry, nonce: Date.now() })
  }
  const showsFiles = filesMode === 'files' || (review.loaded && section === null)
  const inFiles = showsFiles
  const drill = useMemo(() => {
    if (inFiles ? !drillable : !symbols || !sections || sectionIdNow === null) return undefined
    const steps = inFiles ? [] : (sections ?? [])
    const names: NonNullable<typeof symbols> = symbols ?? new Map()
    const pattern = symbolPattern([...names.keys()]) ?? (drillable ? ANY_IDENTIFIER : null)
    if (!pattern) return undefined
    const declaredNames: ReadonlySet<string> = new Set(names.keys())
    const precise = (path: string) => typeIndex !== null && coversFile(typeIndex, path)
    const locate = (file: string, line: number) => {
      if (!inFiles) return stepShowing(steps, parsed, file, line)
      const inDiff = parsed.get(file)?.lines.find((other) => other.kind !== 'del' && other.newNo === line)
      return inDiff ? { sectionId: FILES_VIEW, key: inDiff.key } : null
    }
    const go = (sectionId: string, line?: StepLine) => {
      if (!inFiles) return drillTo(sectionIdNow ?? sectionId, sectionId, line)
      if (line) jumpInFiles(line)
    }
    const titleOf = (id: string) => steps.find((candidate) => candidate.id === id)?.title ?? id
    const fileOf = (path: string) => path.slice(path.lastIndexOf('/') + 1)
    const placeItem = (file: string, line: number, label: string): PickItem => {
      const shown = locate(file, line)
      const code = parsed.get(file)?.lines.find((other) => other.kind !== 'del' && other.newNo === line)?.text.trim()
      return shown
        ? { label, sub: titleOf(shown.sectionId), code, sectionId: shown.sectionId, line: { path: file, key: shown.key } }
        : { label, sub: parsed.has(file) ? 'in no step · shows it here' : 'not changed in this PR · shows it here', peek: { path: file, line } }
    }
    const openItem = (item: PickItem, title: string) => {
      if (item.peek) {
        setDrillMenu(null)
        return setPeek({ ...item.peek, title })
      }
      if (item.sectionId) go(item.sectionId, item.line)
    }
    const control: DrillControl & { openItem: typeof openItem } = {
      pattern,
      fields: new Set(fieldNames),
      openItem,
      patternFor: (path: string) => (drillable && precise(path) ? ANY_IDENTIFIER : pattern),
      noteAt: (path: string, newNo: number | null) => (newNo === null ? undefined : methodNotes?.get(`${path}|${newNo}`)),
      outsideAt: (path: string, newNo: number | null) => (newNo === null ? null : (outsideNames?.get(`${path}|${newNo}`) ?? null)),
      namesAt: (path: string, newNo: number | null, text: string) => {
        if (!drillable || !precise(path)) return inFiles ? NO_NAMES : null
        if (newNo === null) return declaredNames
        const declared = declarationOf(text)?.name
        const used = drillable.get(`${path}|${newNo}`)
        const related = typeIndex ? relatedNamesAt(typeIndex, path, newNo) : undefined
        return declared || related ? new Set([...(used ?? []), ...(related ?? []), ...(declared ? [declared] : [])]) : (used ?? NO_NAMES)
      },
      wants: (event: Parameters<typeof clickMatches>[1]) =>
        clickMatches(settings.drillKey, event) || isTapInPickedLine(event) ? ('declaration' as const) : clickMatches(settings.usesKey, event) ? ('uses' as const) : null,
      onDrill: (click: DrillClick) => {
        const { name, at, qualifier, path, line, column } = click
        drillOrigin.current = line ? { path, key: line.key } : null
        const known = typeIndex && line ? useAt(typeIndex, path, line.newNo, name, column) : null
        const implementations = !known && typeIndex && line?.newNo ? implementationsOf(typeIndex, path, line.newNo, name) : []
        const supers = !known && typeIndex && line?.newNo ? interfacesOf(typeIndex, path, line.newNo, name) : []
        if (implementations.length + supers.length > 0) {
          const down = implementations.map((impl) => placeItem(impl.file, impl.line, implementationLabel(impl)))
          const up = supers.map((impl) => placeItem(impl.ifaceFile, impl.ifaceLine, interfaceLabel(impl)))
          const [only, ...more] = [...down, ...up]
          if (more.length === 0) return openItem(only, only.label)
          return setDrillMenu({
            ...at,
            title: down.length > 0 ? `${down.length} implementations of ${name}` : `${name} implements ${up.length} interfaces`,
            groups: [
              { heading: 'Implementations', items: down },
              { heading: 'Implements', items: up },
            ].filter((group) => group.items.length > 0),
          })
        }
        const declaredOnThisLine =
          !known && line !== null && (declarationOf(line.text)?.name === name || (typeIndex !== null && line.newNo !== null && usesOfDeclaration(typeIndex, path, line.newNo, name).length > 0))
        if (declaredOnThisLine) return control.onUses(click)
        if (known) {
          const implementations = typeIndex && known.kind !== 'type' && known.defFile && known.defLine ? implementationsOf(typeIndex, known.defFile, known.defLine, name) : []
          if (implementations.length > 0 && known.defFile && known.defLine) {
            return setDrillMenu({
              ...at,
              title: `${name} is called through the interface ${implementations[0].iface}`,
              groups: [
                { heading: 'Interface method', items: [placeItem(known.defFile, known.defLine, `${implementations[0].iface}.${name}`)] },
                { heading: 'Implementations', items: implementations.map((impl) => placeItem(impl.file, impl.line, implementationLabel(impl))) },
              ],
            })
          }
          const shown = known.defFile && known.defLine ? locate(known.defFile, known.defLine) : null
          if (shown && known.defFile) return go(shown.sectionId, { path: known.defFile, key: shown.key })
          const exact = targetsOfUse(known, names.get(name) ?? [])
          if (exact.length > 0) return go(exact[0].sectionId)
          const viewedAt = known.defFile ? parsed.get(known.defFile)?.lines.find((other) => other.kind !== 'del' && other.newNo === known.defLine) : undefined
          if (viewedAt && known.defFile && known.defLine) {
            setDrillMenu(null)
            return setPeek({ path: known.defFile, line: known.defLine, title: name, note: 'changed in this PR, already viewed, in no step' })
          }
          if (known.defFile && known.defLine) {
            setDrillMenu(null)
            return setPeek({ path: known.defFile, line: known.defLine, title: name })
          }
          return setToast({ id: Date.now(), message: describeElsewhere(known) })
        }
        if (inFiles) return
        const above = line ? (parsed.get(path)?.lines ?? []).filter((other) => other.kind !== 'del' && other.idx < line.idx).map((other) => other.text) : []
        const receiver = qualifier ? receiverTypeOf(qualifier, above, typeFacts) : null
        const targets = narrowByReceiver(narrowTargets(names.get(name) ?? [], qualifier), receiver).filter((target) => target.sectionId !== sectionIdNow)
        if (targets.length === 1) go(targets[0].sectionId)
        if (targets.length > 1) {
          setDrillMenu({
            ...at,
            title: 'Several declarations share this name',
            groups: [{ heading: null, items: targets.map((target) => ({ label: target.label, sub: titleOf(target.sectionId), sectionId: target.sectionId })) }],
          })
        }
      },
      onUses: ({ name, at, qualifier, path, line, column }: DrillClick) => {
        drillOrigin.current = line ? { path, key: line.key } : null
        const targets = names.get(name) ?? []
        const declaredHere = line ? declarationOf(line.text) : null
        const mode = declaredHere?.name === name ? (declaredHere.isMethod ? 'method' : 'plain') : useModeOf(targets, qualifier)
        const known = typeIndex && line ? useAt(typeIndex, path, line.newNo, name, column) : null
        const declaration =
          known?.defFile && known.defLine
            ? { file: known.defFile, line: known.defLine }
            : !known && typeIndex && precise(path) && line?.newNo && (declaredHere?.name === name || usesOfDeclaration(typeIndex, path, line.newNo, name).length > 0)
              ? { file: path, line: line.newNo }
              : null
        const exactUses = (): SymbolUse[] => {
          if (!typeIndex || !declaration) return []
          const order = new Map(steps.map((candidate, position) => [candidate.id, position]))
          const seen = new Set<string>()
          const found: SymbolUse[] = []
          for (const use of usesOfDeclaration(typeIndex, declaration.file, declaration.line, name)) {
            const usedAt = parsed.get(use.file)?.lines.find((other) => other.kind !== 'del' && other.newNo === use.line)
            const shown = locate(use.file, use.line)
            if (!usedAt || !shown || seen.has(`${use.file}|${shown.key}`)) continue
            seen.add(`${use.file}|${shown.key}`)
            found.push({ sectionId: shown.sectionId, path: use.file, lineKey: shown.key, lineNo: usedAt.newNo, text: usedAt.text.trim(), isTest: isTestPath(use.file) })
          }
          const rank = (use: SymbolUse) => order.get(use.sectionId) ?? 0
          return found.sort((a, b) => Number(a.isTest) - Number(b.isTest) || rank(a) - rank(b) || a.path.localeCompare(b.path) || (a.lineNo ?? 0) - (b.lineNo ?? 0))
        }
        const uses = (declaration ? exactUses() : findUses(name, mode, steps, parsed, targets)).filter((use) => !(use.path === path && use.lineKey === line?.key))
        const interfaces = typeIndex && declaration ? interfacesOf(typeIndex, declaration.file, declaration.line, name).filter((impl) => impl.kind !== 'type') : []
        const seenCalls = new Set<string>()
        const throughInterface = interfaces.map((impl) => ({
          heading: `Called through the interface ${impl.iface}`,
          items: (typeIndex ? usesOfDeclaration(typeIndex, impl.ifaceFile, impl.ifaceLine, name) : [])
            .filter((use) => {
              const key = `${use.file}|${use.line}`
              if (seenCalls.has(key)) return false
              seenCalls.add(key)
              return true
            })
            .sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line)
            .map((use) => placeItem(use.file, use.line, `${fileOf(use.file)}:${use.line}`)),
        })).filter((group) => group.items.length > 0)
        const callsThrough = throughInterface.flatMap((group) => group.items)
        if (uses.length === 0 && callsThrough.length === 0) return setToast({ id: Date.now(), message: `${name} is not used anywhere else in the changed lines` })
        if (uses.length === 0 && callsThrough.length === 1) return openItem(callsThrough[0], `${name}, called through ${interfaces[0].iface}`)
        if (uses.length === 1 && callsThrough.length === 0) return go(uses[0].sectionId, { path: uses[0].path, key: uses[0].lineKey })
        const items = (wanted: boolean) =>
          uses
            .filter((use) => use.isTest === wanted)
            .map((use) => ({
              label: `${fileOf(use.path)}:${use.lineNo ?? ''}`,
              sub: titleOf(use.sectionId),
              code: use.text,
              sectionId: use.sectionId,
              line: { path: use.path, key: use.lineKey },
            }))
        setDrillMenu({
          ...at,
          title: callsThrough.length > 0 ? `${uses.length + callsThrough.length} uses of ${name}` : `${uses.length} uses of ${name} in the changes`,
          groups: [
            { heading: 'Production', items: items(false) },
            { heading: 'Tests', items: items(true) },
            ...throughInterface,
          ].filter((group) => group.items.length > 0),
        })
      },
    }
    return control
  }, [inFiles, filesKey, symbols, fieldNames, drillable, methodNotes, outsideNames, sections, parsed, typeFacts, typeIndex, sectionIdNow, settings.drillKey, settings.usesKey, review.selectSection])

  useEffect(() => {
    stepHistory.current = reviewKey ? storedStepHistory(reviewKey) : EMPTY_STEP_HISTORY
    setHistoryVersion((version) => version + 1)
  }, [reviewKey])

  useEffect(() => {
    const drilled = arrivingByDrill.current
    const arrivedAt = arrivingAtLine.current
    arrivingByDrill.current = false
    arrivingAtLine.current = null
    const history = stepHistory.current
    if (skipHistoryOnce.current) {
      skipHistoryOnce.current = false
      return
    }
    if (sectionIdNow === null || history.entries[history.cursor]?.id === sectionIdNow) return
    const entries = [...history.entries.slice(0, history.cursor + 1), { id: sectionIdNow, drilled, ...(drilled && arrivedAt ? { line: arrivedAt } : {}) }].slice(-MAX_STEP_HISTORY)
    stepHistory.current = { entries, cursor: entries.length - 1 }
    if (reviewKey) rememberStepHistory(reviewKey, stepHistory.current)
    setHistoryVersion((version) => version + 1)
  }, [sectionIdNow, reviewKey])

  const travel = useCallback(
    (delta: -1 | 1) => {
      const history = stepHistory.current
      const entry = history.entries[history.cursor + delta]
      if (!entry || !sections?.some((candidate) => candidate.id === entry.id)) return
      stepHistory.current = { ...history, cursor: history.cursor + delta }
      if (reviewKey) rememberStepHistory(reviewKey, stepHistory.current)
      setHistoryVersion((version) => version + 1)
      review.selectSection(entry.id)
      const line = stepLineOf(entry.line)
      if (line) setFlash({ ...line, nonce: Date.now() })
      else scrollToStepTop()
    },
    [sections, review.selectSection, reviewKey],
  )

  useEffect(() => {
    if (tab !== 'changes') return
    const onKey = (event: KeyboardEvent) => {
      const direction = keyPressed('stepBack', event, 'never') ? -1 : keyPressed('stepForward', event, 'never') ? 1 : 0
      if (direction === 0) return
      event.preventDefault()
      if (!showsFiles) travel(direction)
      else travelInFiles(direction)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [showsFiles, tab, travel])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!keyPressed('reloadPr', event) || document.querySelector('.menu-backdrop, .dialog-backdrop, .sf-overlay')) return
      event.preventDefault()
      reloadCurrent()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [reloadCurrent])

  const historyNow = stepHistory.current
  const cameByDrill = historyNow.entries[historyNow.cursor]?.drilled === true
  const backTarget = cameByDrill
    ? (sections?.find((candidate) => candidate.id === historyNow.entries[historyNow.cursor - 1]?.id) ?? null)
    : null
  const goBack = () => travel(-1)

  const overview = section ? typeStepFor(section) : null
  const fieldsControl = overview
    ? {
        notes: review.cycle?.fieldNotes?.[overview.id] ?? null,
        busy: review.fieldsBusyFor === overview.id || placeInQueue(review.queue, `${FIELDS_KIND}${overview.id}`) !== null,
        disabled: !review.state.target,
        titleOf: (id: string) => sections?.find((candidate) => candidate.id === id)?.title ?? id,
        onCancel: () => review.cancelFields(overview.id),
        onExplain: () =>
          review.explainFields(
            overview.id,
            overview.title,
            Object.entries(overview.keys).flatMap(([path, keys]) => {
              const diff = parsed.get(path)
              return diff ? [{ path, lines: scopeDiff(diff, new Set(keys)).lines }] : []
            }),
          ),
      }
    : null

  const markSectionViewed = () => {
    if (!section) return
    const entries = Object.entries(section.keys)
    const hasUnviewed = entries.some(([path, keys]) => keys.some((key) => !viewedOf(viewedRef.current, path).has(key)))
    if (hasUnviewed) {
      const next = entries.reduce((state, [path, keys]) => setViewed(state, path, keys, true), viewedRef.current)
      commit(next, `Marked step "${section.title}" as viewed`, true)
    }
    if (walkPosition < walked.length - 1) return stepSection(1)
    const left = firstUnviewedSection()
    if (left) review.selectSection(left.id)
    scrollToStepTop()
  }

  const addLineComment = useCallback(
    (path: string, line: DiffLine, text: string) =>
      addComment({
        sectionId:
          sections?.find((candidate) => candidate.keys[path]?.includes(line.key))?.id ??
          (scopedRef.current?.get(path)?.lines.some((shown) => shown.key === line.key) ? sectionIdRef.current : null),
        path,
        lineKey: line.key,
        lineLabel: line.newNo !== null ? `line ${line.newNo}` : `removed line ${line.oldNo}`,
        excerpt: line.text,
        text,
      }),
    [addComment, sections],
  )

  const askAboutLine = useCallback(
    (path: string, line: DiffLine, text: string, draft: string) => {
      const shown = scopedRef.current?.get(path)?.lines ?? []
      const at = shown.findIndex((candidate) => candidate.key === line.key)
      const context =
        at >= 0
          ? shown.slice(Math.max(0, at - ASK_CONTEXT_LINES), at + ASK_CONTEXT_LINES + 1)
          : (parsedRef.current.get(path)?.lines ?? []).filter((candidate) => Math.abs(candidate.idx - line.idx) <= ASK_CONTEXT_LINES)
      return review.ask(path, line, context, text, draft)
    },
    [review.ask],
  )

  const threadsByPath = useMemo(() => {
    const byPath = new Map<string, typeof review.state.questions>()
    for (const thread of review.state.questions) byPath.set(thread.path, [...(byPath.get(thread.path) ?? []), thread])
    return byPath
  }, [review.state.questions])

  const commentThreadsByPath = useMemo(() => {
    const byPath = new Map<string, typeof review.threads>()
    for (const thread of review.threads) {
      if (thread.path === null) continue
      byPath.set(thread.path, [...(byPath.get(thread.path) ?? []), thread])
    }
    return byPath
  }, [review.threads])
  const askOnComment = useCallback((id: number, text: string) => review.askOnComment(id, text), [review.askOnComment])
  const conversationCount =
    review.threads.length + review.state.questions.length + Object.keys(review.cycle?.explanations ?? {}).length

  useEffect(() => {
    if (filesMode !== 'review' || tab !== 'changes') return
    const onKey = (event: KeyboardEvent) => {
      if (document.querySelector('.menu-backdrop, .dialog-backdrop')) return
      const direction = keyPressed('nextStep', event) ? 1 : keyPressed('prevStep', event) ? -1 : 0
      if (direction === 0) return
      event.preventDefault()
      stepSection(direction)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [filesMode, tab, stepSection])

  const explainFor = (path: string, diff: ParsedDiff) => {
    if (!section) return undefined
    const key = explainKey(section.id, path)
    return {
      id: key,
      text: review.cycle?.explanations?.[key] ?? null,
      busy: review.explainingKey === key || placeInQueue(review.queue, `${EXPLAIN_KIND}${key}`) !== null,
      disabled: !review.state.target,
      onExplain: () => review.explain(section.id, path, diff.lines),
      onCancel: () => review.cancelExplain(section.id, path),
    }
  }


  const startOrdering = (reason: string) => {
    setAskingReason(false)
    return review.generateOrder({ typesFirst: settings.typesFirst, reason })
  }
  const reorder = (choice: ReorderChoice, why: string) => {
    if (choice === 'keep-first') {
      const repaired = review.orderLog.findLast((entry) => entry.pr === prKey && entry.mode === 'repair')
      return repaired && review.keepFirstOrder(repaired.id)
    }
    switchTab('changes')
    setFilesMode('review')
    return review.generateOrder({ typesFirst: settings.typesFirst, reason: why || (choice === 'new-lines' ? 'Place the new lines' : 'Prepared again'), keep: choice === 'new-lines', fresh: choice === 'fresh' })
  }
  const { autoOrder, clearAutoOrder } = review
  // A reload that finds nothing new keeps the same data, so loads are counted, not compared.
  const cycleEnd = useRef<{ order: typeof autoOrder; loads: number } | null>(null)
  useEffect(() => {
    if (!autoOrder || !data) return
    if (cycleEnd.current?.order !== autoOrder) cycleEnd.current = { order: autoOrder, loads }
    if (cycleEnd.current.loads === loads || loading || refreshing || review.busy) return
    clearAutoOrder()
    const pushed = data.pr.headSha !== autoOrder.from?.pr.headSha
    const asked = review.replies.asks.length
    if (pushed && asked > 0) {
      return setToast({
        id: Date.now(),
        message: `Claude finished round ${autoOrder.cycle} and asks ${asked} question${asked === 1 ? '' : 's'}. Answer first, then Claude prepares the new changes. Prepare again… does it now.`,
      })
    }
    if (!pushed) setToast({ id: Date.now(), message: `Claude finished round ${autoOrder.cycle}. No new commits.` })
    if (!pushed) review.carryOrder()
  }, [autoOrder, data, loads, loading, refreshing, review.busy, review.replies.asks.length])
  const { changesFocus, explainFocus, consoleFocus, focus, sideHidden } = fullScreenParts({ wanted: focusWanted, tab, onStep: section !== null, showsFiles, explainPage: walkthrough.shown.view?.page != null, claudeChat: claudeView === 'chat', sidebarCollapsed })
  const canFocus = tab === 'changes' ? true : tab === 'walkthrough' ? walkthrough.shown.view?.page != null : tab === 'claude' && claudeView === 'chat'
  useLineKeys(tab === 'changes')
  useTapLines(tab === 'changes')
  const toggleFocus = useCallback(() => {
    setFocusWanted((wanted) => !wanted)
    window.requestAnimationFrame(scrollToStepTop)
  }, [])
  const toggleExplainFocus = useCallback(() => setFocusWanted((wanted) => !wanted), [])
  useEffect(() => {
    if (tab !== 'changes' || (!section && !showsFiles)) return
    const onKey = (event: KeyboardEvent) => {
      if (document.querySelector('.menu-backdrop, .dialog-backdrop')) return
      if (keyPressed('fullScreen', event) || (focus && keyPressed('leaveFullScreen', event))) {
        event.preventDefault()
        toggleFocus()
        return
      }
      if (!focus || !section) return
      const direction = keyPressed('fullScreenNext', event) ? 1 : keyPressed('fullScreenPrev', event) ? -1 : 0
      if (direction === 0) return
      event.preventDefault()
      stepSection(direction)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [section, tab, filesMode, focus, toggleFocus, stepSection])
  const { hub, error: hubFailure } = useHub()
  const hubRepo = data ? `${data.ref.owner}/${data.ref.repo}` : ''
  const hubProject =
    (data && hub?.projects.find((candidate) => candidate.prs.some((pr) => pr.repo === hubRepo && pr.number === data.ref.number))) || null
  useEffect(() => {
    if (!data) return
    const base = prPageTitle(data.pr.title, data.ref.number, hubProject?.title)
    document.title = review.busy && review.run?.kind === 'review' ? `⏳ ${base}` : base
  }, [data, review.busy, review.run?.kind, hubProject?.title])
  const openState = data?.pr.state
  const openSha = data?.pr.headSha
  const openNumber = data?.ref.number
  useEffect(() => {
    if (openState && openSha && openNumber !== undefined) refreshHubWhenBehind({ repo: hubRepo, number: openNumber, state: openState, headSha: openSha })
  }, [hub, hubRepo, openNumber, openState, openSha])
  const builtOnThis = (() => {
    if (!hubProject || !data) return []
    const inRepo = hubProject.prs.filter((pr) => pr.repo === hubRepo && pr.state === 'open')
    const found: string[] = []
    const visit = (parent: number, seen: Set<number>) => {
      for (const pr of inRepo) {
        if (pr.parent !== parent || seen.has(pr.number)) continue
        seen.add(pr.number)
        found.push(pr.headRef)
        visit(pr.number, seen)
      }
    }
    visit(data.ref.number, new Set([data.ref.number]))
    return found
  })()
  stackedBranchesRef.current = builtOnThis
  const approval = review.state.approval ?? null
  const merges = useMergeQueue()
  const [mergeError, setMergeError] = useState<string | null>(null)
  const mergeEntry = data ? (merges.entries.find((entry) => entry.owner === data.ref.owner && entry.repo === data.ref.repo && entry.number === data.ref.number) ?? null) : null
  const hubPr = hubProject?.prs.find((pr) => pr.repo === hubRepo && pr.number === data?.ref.number) ?? null
  const isApproved = approval !== null && data !== null && approval.sha === data.pr.headSha
  const [shownTicket, setShownTicket] = useState<string | null>(null)
  const prIsOpen = data !== null && offer.review
  const reloadedForMerge = useRef<string | null>(null)
  useEffect(() => {
    // It merged while this page was open: what is on screen still belongs to the open PR.
    if (hubPr?.state !== 'merged' || !prIsOpen || openNumber === undefined || reloadedForMerge.current === `${hubRepo}#${openNumber}`) return
    reloadedForMerge.current = `${hubRepo}#${openNumber}`
    reloadCurrent()
  }, [hubPr?.state, prIsOpen, hubRepo, openNumber])
  const isMine = data?.pr.mine !== false
  const mergeQueued = mergeEntry !== null && mergeEntry.state !== 'merged'
  // The app merged it: the page reads the PR again instead of waiting for its next poll of GitHub.
  const mergedByApp = mergeEntry?.state === 'merged' && data?.pr.state === 'open'
  useEffect(() => {
    if (mergedByApp) reloadCurrent()
  }, [mergedByApp, reloadCurrent])
  const ref = data ? formatPrRef(data.ref) : ''
  const saying = (work: Promise<unknown>) => {
    setMergeError(null)
    setToast(null)
    return work.then(() => refreshHub(true)).catch((failure: unknown) => setMergeError(failure instanceof Error ? failure.message : String(failure)))
  }
  const approveOnly = () => saying(review.approve().then((approved) => approved && setToast({ id: Date.now(), message: mergeQueued ? 'Approved: the merge goes on' : 'Approved, not in the merge queue' })))
  const approveAndMerge = () =>
    saying(
      (isApproved ? Promise.resolve(true) : review.approve())
        .then((approved) => (approved ? merges.queue(ref) : Promise.reject(new Error('The approval could not be saved, so the PR was not queued'))))
        .then(() => setToast({ id: Date.now(), message: `${isApproved ? '' : 'Approved · '}in the merge queue: the app merges it when it can` })),
    )
  const previewOffered = previewTest.view?.offered === true
  // Approving a frontend PR with a preview tests it there; it never queues the merge. Its tab holds Merge.
  const previewTested = data !== null && previewTest.view?.test != null && !isOldTest(previewTest.view, data.pr.headSha)
  // Testing says nothing about the code, so it does not approve it.
  const testOnPreview = () =>
    saying(
      previewTest.start().then(() => {
        switchTab('preview')
        setToast({ id: Date.now(), message: 'Checking first, then testing on the preview' })
      }),
    )
  const approveAndTest = () =>
    saying(
      (isApproved ? Promise.resolve(true) : review.approve())
        .then((approved) => (approved ? previewTest.start() : Promise.reject(new Error('The approval could not be saved, so the test did not start'))))
        .then(() => {
          switchTab('preview')
          setToast({ id: Date.now(), message: `${isApproved ? '' : 'Approved · '}checking first, then testing on the preview` })
        }),
    )
  const stopMerging = () => saying(merges.cancel(ref).then(() => setToast({ id: Date.now(), message: 'Out of the merge queue. Your approval stays.' })))
  const retryMerge = (hint: string) => saying(merges.retry(ref, hint))
  const closeThisPr = () =>
    saying(
      merges.close(ref).then(() => {
        setToast({ id: Date.now(), message: `Closed ${ref.slice(ref.indexOf('#'))}` })
        reloadCurrent()
      }),
    )
  const item = (id: string, label: string, run: () => unknown, over: Partial<MoreItem> = {}): MoreItem => ({ id, label, run, ...over })
  const moreItems: MoreItem[][] = [
    [
      ...(prIsOpen && !preReview.running ? [item('pre-review', 'Let Claude check it first', () => (setMoreOpen(true), preReview.start()), { hint: 'Another Claude reads this PR and shows you what it finds. It changes nothing.' })] : []),
      item('reload', `Reload${keyHint('reloadPr')}`, reloadCurrent),
    ],
    prIsOpen
      ? [
          ...(previewOffered && !mergeQueued ? [item('preview-test', 'Test on preview', testOnPreview, { hint: 'Checks the backend and the preview, then tests this PR on its preview. It never merges: Merge is beside the results.' })] : []),
          ...(isMine && !mergeQueued && previewOffered ? [item('approve-merge-untested', isApproved ? 'Merge without preview test' : 'Approve & merge without preview test', approveAndMerge, { hint: `${isApproved ? 'Merges the PR' : 'Approves this commit and merges the PR'} when it can, without the preview test. The page notes that it was not tested.` })] : []),
          ...(isMine && !mergeQueued && !previewOffered ? [item('approve-merge', isApproved ? 'Merge when ready' : 'Approve and merge', approveAndMerge, { hint: `${isApproved ? 'The' : 'Approves this commit. The'} app merges it once the pull requests before it are merged, nothing is in conflict and the checks pass. You can close this page.` })] : []),
          ...(isApproved ? [] : [item('approve', mergeQueued ? 'Approve the new changes' : 'Approve only', approveOnly)]),
          ...(mergeQueued ? [item('stop-merging', 'Stop merging', stopMerging, { hint: 'Takes it out of the merge queue and keeps your approval' })] : []),
          ...(approval ? [item('unapprove', 'Take back my approval', () => saying((mergeQueued ? merges.cancel(ref) : Promise.resolve()).then(() => review.unapprove())), { hint: mergeQueued ? 'Removes your approval, so it also leaves the merge queue' : 'Removes your approval' })] : []),
        ]
      : [],
    prIsOpen && isMine ? [item('close', 'Close PR', closeThisPr, { danger: true, confirm: `Click again to close ${ref.slice(ref.indexOf('#'))}`, hint: 'Closes the PR on GitHub without merging. The branch stays.' })] : [],
  ]
  const prTickets = data ? ticketsOfPr(data.pr.title, hubProject?.prs.find((pr) => pr.number === data.ref.number)?.tickets ?? [], hubProject?.ticket ?? null) : []
  const crumbs = data && hubProject ? crumbsOf(hubProject, hubRepo, data.ref.number) : null
  const prKey = data ? formatPrRef(data.ref) : ''
  const { carryOrder } = review
  const lastCycleNow = review.lastCycle
  const canCarry =
    data !== null && offer.review && !loading && !refreshing && !review.busy && !autoOrder && !!lastCycleNow?.finishedAt && !!lastCycleNow.sections && lastCycleNow.headSha === data.pr.headSha
  useEffect(() => {
    if (canCarry) carryOrder()
  }, [canCarry, carryOrder])
  const openCycleNow = review.cycle && !review.cycle.sentAt ? review.cycle : null
  const orderIsStale =
    data !== null && offer.review && !loading && !refreshing && !review.busy && !autoOrder && !!openCycleNow?.sections && openCycleNow.headSha !== data.pr.headSha
  const staleOrderKey = orderIsStale && data && openCycleNow ? `${formatPrRef(data.ref)}#${openCycleNow.number}@${data.pr.headSha}` : null
  const [placedFor, setPlacedFor] = useState<string | null>(null)
  const { adoptNow } = review
  useEffect(() => {
    if (!staleOrderKey || placedFor === staleOrderKey) return
    void saveQueue.current
      .then(() => placeNewLines(prKey))
      .then(({ outcome }) => {
        if (outcome === 'busy') return
        setPlacedFor(staleOrderKey)
        if (outcome === 'kept') setToast({ id: Date.now(), message: 'The new commits changed nothing you still have to read. The steps stay the same.' })
        adoptNow()
      })
      .catch(() => setPlacedFor(staleOrderKey))
  }, [staleOrderKey, placedFor, prKey, adoptNow])
  const knownOrderEvent = useRef<{ pr: string; id: string | null } | null>(null)
  const checkOrderEvent = useCallback(async () => {
    if (!prKey) return
    const latest = await lastOrderEvent(prKey).catch(() => undefined)
    if (latest === undefined) return
    const known = knownOrderEvent.current
    knownOrderEvent.current = { pr: prKey, id: latest?.id ?? null }
    if (known?.pr !== prKey || !latest || latest.id === known.id || latest.undoneAt) return
    setToast({
      id: Date.now(),
      message: latest.text.replace(/ of #\d+$/, '.'),
      stays: true,
      undo: () =>
        undoEvent(latest.id).then(
          () => {
            adoptNow()
            setToast({ id: Date.now(), message: 'The steps from before are back' })
          },
          (failure: unknown) => setToast({ id: Date.now(), message: `Not undone: ${failure instanceof Error ? failure.message : String(failure)}` }),
        ),
    })
  }, [prKey, adoptNow])
  useTopic(prKey ? ['events'] : null, checkOrderEvent)
  useTopic(data ? [prGithubTopic({ repo: `${data.ref.owner}/${data.ref.repo}`, number: data.ref.number })] : null, reloadCurrent, { first: false })
  useEffect(() => {
    if (review.sessionWanted === null) return
    setSessionOpen(true)
    // Chosen: what you asked for goes on, so the panel gets out of its way.
    return () => setSessionOpen(false)
  }, [review.sessionWanted])
  const jumpToReply = ({ thread }: ReplyRow) => {
    const { path, lineKey } = thread
    const showingStep = path && lineKey && isSourceKey(lineKey) ? sections?.find((candidate) => candidate.id === thread.sectionId && contextNumbersOf(candidate).get(path)?.has(Number(lineKey.slice(lineKey.indexOf(':') + 1)))) : undefined
    if (path && lineKey && showingStep) {
      setFilesMode('review')
      review.selectSection(showingStep.id)
      return setFlash({ path, key: lineKey, nonce: Date.now() })
    }
    if (!path || !lineKey || !parsed.get(path)?.lines.some((line) => line.key === lineKey)) {
      setToast({ id: Date.now(), message: path ? 'That line is no longer in the changes. Here is the conversation.' : 'This comment is not on a line. Here is the conversation.' })
      switchTab('claude', 'cycles')
      return
    }
    const step = sections?.find((candidate) => candidate.keys[path]?.includes(lineKey))
    if (step && filesMode === 'review') review.selectSection(step.id)
    else setFilesMode('files')
    setFlash({ path, key: lineKey, nonce: Date.now() })
  }
  const skipFiles = useMemo(
    () =>
      data && offer.review && skipPending.pr === formatPrRef(data.ref) && !skipHidden.includes(skipPending.pr)
        ? skipPending.files.map((file) => ({ ...file, keys: file.keys.filter((key) => !viewedOf(viewed, file.path).has(key)) })).filter((file) => file.keys.length > 0)
        : [],
    [data, offer, skipPending, skipHidden, viewed],
  )
  const applySkip = () => {
    const lines = skipFiles.reduce((sum, file) => sum + file.keys.length, 0)
    commit(
      skipFiles.reduce((state, file) => setViewed(state, file.path, file.keys, true), viewedRef.current),
      `Marked ${lines} line${lines === 1 ? '' : 's'} of test builders as viewed`,
      true,
    )
    void applyBuilderSkip(skipPending.pr).catch(() => undefined)
  }
  const openAsks = review.replies.asks.filter((row) => row.pending.length === 0).length
  const showOpenAsks = () => {
    setFocusWanted(false)
    switchTab('changes')
    window.setTimeout(() => document.querySelector('.claude-replies')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 80)
  }
  const claudeReplies = (
    <ClaudeReplies
      cycle={review.state.cycles.filter((entry) => entry.finishedAt !== null).slice(-1)[0]?.number ?? null}
      asks={review.replies.asks}
      leftAsIs={review.replies.leftAsIs}
      onJump={jumpToReply}
      onAnswer={review.queueOnComment}
      onAskNow={askOnComment}
      replyingId={review.replyingId}
      onEdit={review.editComment}
      onDelete={review.deleteComment}
    />
  )
  const finishedOrders = review.orderLog.filter((entry) => entry.status === 'done' && entry.durationMs !== undefined)
  const ownOrders = finishedOrders.filter((entry) => entry.pr === prKey)
  const orderDurations = (ownOrders.length > 0 ? ownOrders : finishedOrders).map((entry) => entry.durationMs ?? 0)
  const expectedOrderMs = median(orderDurations) ?? DEFAULT_ORDER_MS
  const lastOwnOrder = ownOrders[ownOrders.length - 1]
  const overshot = Boolean(lastOwnOrder && repairOvershot(lastOwnOrder))
  const runElapsed = useElapsed(review.busy ? (review.run?.startedAt ?? null) : null)
  const machines = useMachines(prKey || null)
  const down = useMachineDown(machines.prMachine)
  const stoppedUpdate = useStoppedUpdate(offer.review ? prKey : '')
  const { demo, checkAgain } = useDemo(offer.end === 'merged' ? (hubProject?.ticket ?? null) : null, { repo: hubRepo, number: openNumber ?? 0 })
  const [conflictShown, setConflictShown] = useState(false)
  useReloadAfterUpdate(review.run, reloadCurrent)
  const openParent = hubProject?.prs.find((pr) => pr.repo === hubRepo && pr.number === hubPr?.basePr && pr.state === 'open')?.number ?? null
  const orderRunning = review.busy && review.run?.kind === 'order'
  const ownOrderNow = review.orderLog.filter((entry) => entry.pr === prKey).slice(-1)[0]
  const stepNow = walked.length > 0 ? { at: Math.max(0, walked.findIndex((candidate) => candidate.id === review.section?.id)) + 1, of: walked.length, viewed: stepsDone, stepViewed: review.section ? sectionProgressOf(review.section.id).done === sectionProgressOf(review.section.id).total : false } : null
  const stepsOnScreen = tab === 'changes' && filesMode === 'review'
  const prFacts = data
    ? prFactsOf({
          pr: data.pr,
          review: review.state,
          run: review.run,
          now: Date.parse(review.run?.startedAt ?? '') + runElapsed,
          seenRuns,
          orderProgress: orderRunning ? (runElapsed > expectedOrderMs ? 'Taking longer than usual' : `About ${formatDuration(expectedOrderMs - runElapsed)} left`) : '',
          orderError: ownOrderNow?.status === 'error' && ownOrderNow.cycle === review.cycle?.number && ownOrderNow.error !== STOPPED_BY_YOU && !ownOrderNow.error?.startsWith('stopped') && !seenRuns.includes(ownOrderNow.id) ? (ownOrderNow.error ?? 'It gave no reason') : null,
          sessionInUse: review.orderBlocked !== null,
          merge: mergeEntry,
          timeline,
          hubApproved: hubPr?.status === 'approved',
          step: stepNow,
          allViewed: doneLines + steps.count.folded === totalLines,
          stepsOnScreen,
          openParent,
          sessionWanted: review.sessionWanted,
          next: crumbs?.next?.number ?? null,
          ending: offer.end ? { by: data.pr.mergedBy ?? null, ago: data.pr.endedAt ? timeAgo(data.pr.endedAt) : null, into: data.pr.baseRef } : null,
          demo,
          project: hubProject ? `${hubProject.ticket} ${hubProject.title}` : null,
          preReview: preReview.view ? (preReview.running ? 'running' : 'done') : null,
          preview: previewOffered ? { tested: previewTested, passed: previewTested && previewTest.view?.mergeEnabled === true } : null,
          machineDown: down ? { name: down.name } : null,
          updateStopped: stoppedUpdate ? { note: stoppedUpdate.reason, canShow: stoppedUpdate.excerpt !== '' && !conflictShown } : null,
          parentMerged: parentMergedOf(hubProject ?? null, hubPr),
        })
    : null
  const barState = prFacts ? whileAway(prState(prFacts), stepsOnScreen) : null
  const mergeFormOpen = offer.review && mergeEntry?.state === 'stopped' && (answeringMerge || (Boolean(mergeEntry.decision) && barState?.id === 'merge-stopped'))
  const shownState = barState && mergeFormOpen && barState.id === 'merge-stopped' ? { ...barState, primary: null, side: barState.side.filter((action) => action.id !== 'tell-claude') } : barState
  const nextStep = () => {
    if (stepsOnScreen) return markSectionViewed()
    switchTab('changes')
    setFilesMode('review')
  }
  const goToNextAnswer = () => {
    const thread = newAnswerList[0]
    if (!thread) return
    const step = stepOfThread(thread, sections ?? [])
    if (step && filesMode === 'review') pickStep(step)
    // The step renders first; then its card is there to scroll to.
    window.setTimeout(() => document.getElementById(`question-${thread.id}`)?.scrollIntoView({ block: 'center', behavior: 'smooth' }), 150)
  }
  const pickStep = (id: string) => {
    review.selectSection(id)
    if (isNarrow()) window.requestAnimationFrame(scrollToStepTop)
  }
  const openLog = () => {
    switchTab('claude', 'chat')
    if (review.run && review.run.status === 'error') setSeenRuns(rememberSeenRun(review.run.id))
  }
  const retryRun = () => {
    const kind = review.run?.kind
    if (kind === 'review') return review.sendReview()
    if (kind === 'order') return startOrdering('Preparing the review stopped before it ended')
    return review.sendChat('The app server restarted while you were working on my last message, so your answer did not reach me. Look at what you already did, finish it, and tell me the result.')
  }
  const BAR_ACTIONS: Record<PrActionId, () => unknown> = {
    'check-machine': recheckMachines,
    'move-machine': () => data && openMove(`pr:${formatPrRef(data.ref)}`),
    'resume-run': async () => {
      const { text } = await resumeRun(prKey)
      if (text) setToast({ id: Date.now(), message: text })
      return retryRun()
    },
    'retry-run': retryRun,
    'open-log': openLog,
    'retry-checks': () => data && review.sendChat(CHECKS_PROMPT(data.ref.number, data.pr.headRef)),
    'retry-merge': () => retryMerge(''),
    'tell-claude': () => setAnsweringMerge(true),
    'stop-merging': stopMerging,
    restack: () => startRestack(hubProject?.ticket ?? '').then((started) => setToast({ id: Date.now(), message: startedText(started) }), (error: unknown) => setToast({ id: Date.now(), message: error instanceof Error ? error.message : String(error) })),
    'resolve-update': () => startUpdateResolve(prKey).catch((error: unknown) => setToast({ id: Date.now(), message: error instanceof Error ? error.message : String(error) })),
    'show-conflict': () => setConflictShown(true),
    reorder: () => setAskingReason(true),
    answer: showOpenAsks,
    'read-replies': () => {
      switchTab('claude', 'cycles')
      review.markRepliesRead()
    },
    'open-requests': () => switchTab('github'),
    'review-changes': () => {
      switchTab('changes')
      if (sections) enterReview()
      else setFilesMode('files')
    },
    'approve-again': approveOnly,
    'check-hold': () => review.sendReview(),
    'send-anyway': () => review.sendReview({ skipCheck: true }),
    'stop-waiting': review.cancelHold,
    watch: () => switchTab('claude', 'chat'),
    'stop-run': review.stop,
    'pick-session': () => setSessionOpen(true),
    order: () => {
      switchTab('changes')
      setFilesMode('review')
      return startOrdering(`First time in round ${review.cycle?.number ?? review.state.cycles.length + 1}`)
    },
    send: () => review.sendReview(),
    'next-step': nextStep,
    'approve-merge': approveAndMerge,
    'preview-test': testOnPreview,
    'approve-test': approveAndTest,
    'open-preview': () => switchTab('preview'),
    approve: approveOnly,
    'open-parent': () => openPage(prLink({ repo: hubRepo, number: openParent ?? 0 })),
    merge: approveAndMerge,
    'open-next': () => crumbs?.next && openPage(prLink(crumbs.next)),
    'stop-pre-review': preReview.stop,
    'open-project': () => hubProject && openPage(itemLink(`feature:${hubProject.ticket}`)),
    'check-demo': () => checkAgain().catch((failure: unknown) => setToast({ id: Date.now(), message: failure instanceof Error ? failure.message : String(failure) })),
  }

  const askedTexts = (review.cycle?.comments ?? []).map((comment) => comment.text)
  const askFor = (lineLabel: string, text: string) => addComment({ sectionId: null, path: null, lineKey: null, lineLabel, excerpt: '', text })
  const preReviewNotice = usePreReviewNotice({
    control: preReview,
    headSha: data?.pr.headSha ?? '',
    started: review.state.cycles.length > 0,
    asked: askedTexts,
    onAsk: (_finding, text) => askFor(FROM_FIRST_CHECK, text),
    inState: barState !== null && [barState, ...barState.more].some((shown) => shown.id === 'checks-running'),
  })
  // A link to the tab opens it on any PR; the tab itself then says that there is nothing to test.
  const hasPreviewTab = tab === 'preview' || ((offer.review || offer.end === 'merged') && (previewOffered || previewTest.view?.test != null))
  const previewNotice = previewOffer({ control: previewTest, mine: isMine, onMerge: approveAndMerge, merge: prFacts ? mergeStageOf(prFacts) : null, onStart: testOnPreview })
  const previewBugsNotice = tab === 'preview' ? null : previewBugs({ control: previewTest, starting: barState?.id !== 'ready-to-send' && (barState?.id !== 'in-review' || readProgress.share === 0), onOpen: () => switchTab('preview') })
  const previewFixNotice = tab === 'preview' ? null : fixNotice(previewTest.view?.progress, () => switchTab('preview'))
  // What went wrong on this page leads the strip, whatever state the PR is in.
  const failure = (id: string, label: string, sub: string, actions: Notice['actions'] = []): Notice => ({ id, label, sub, actions, shape: 'stopped', leadsFrom: 'machine-down' })
  const failures: Notice[] = [
    ...(error ? [failure('not-loaded', 'Not loaded', error, data ? [{ label: 'Try again', run: reloadCurrent }] : [])] : []),
    ...(saveError ? [failure('not-saved', 'What you viewed was not saved', saveError)] : []),
    ...(review.queuePaused !== null && review.queue.length > 0
      ? [failure('queue-paused', 'Waiting requests are paused', `The last request failed (${review.queuePaused}). ${plural(review.queue.length, 'request')} still ${review.queue.length === 1 ? 'waits' : 'wait'}`, [{ label: 'Delete them', look: 'ghost', run: review.clearQueue }, { label: 'Continue', look: 'primary', run: review.resumeQueue }])]
      : []),
    ...(review.error ? [failure('review-error', 'Not done', review.error, [{ label: 'Dismiss', run: review.clearError }])] : []),
    ...(mergeError ? [failure('merge-error', 'Not done', mergeError, [{ label: 'Dismiss', run: () => setMergeError(null) }])] : []),
  ]
  const notices: Notice[] = !data
    ? failures
    : [
        ...failures,
        ...(orderIsStale && placedFor === staleOrderKey && openCycleNow
          ? [
              {
                id: 'stale-order',
                label: 'New commits since the steps were made',
                sub: 'Steps can show old or empty code',
                shape: 'needs-you' as const,
                leadsFrom: 'in-review' as const,
                actions: [
                  { label: 'Prepare again…', look: 'ghost' as const, run: () => setAskingReason(true) },
                  {
                    label: 'Place the new lines',
                    look: 'primary' as const,
                    hint: 'Keeps the steps and your comments. Claude only places the lines the new commits added or changed.',
                    run: () => review.generateOrder({ typesFirst: settings.typesFirst, reason: 'New commits came after the steps were made: place the new lines', keep: true }),
                  },
                ],
              },
            ]
          : []),
        ...(previewFixNotice && offer.review ? [previewFixNotice] : []),
        ...(previewBugsNotice && offer.review ? [previewBugsNotice] : []),
        ...(preReviewNotice && offer.review ? [preReviewNotice] : []),
        ...(builderProblems.length > 0
          ? [
              {
                id: 'builder-in-production',
                label: `A test builder is used in production code in ${plural(builderProblems.length, 'place')}`,
                shape: 'needs-you' as const,
                body: (
                  <ul className="pr-more-places">
                    {builderProblems.map((problem) => (
                      <li key={findingPlace(problem)}>{findingPlace(problem)}</li>
                    ))}
                  </ul>
                ),
              },
            ]
          : []),
        ...(skipFiles.length > 0
          ? [
              skipNotice(skipFiles, applySkip, () => {
                rememberSkipDismissed(skipPending.pr)
                setSkipHidden(skipDismissed())
              }),
            ]
          : []),
        ...(data.files.length < data.pr.changedFiles ? [{ id: 'files-missing', label: `GitHub gave only ${data.files.length} of ${data.pr.changedFiles} files`, sub: 'That is its limit. Read the other files on GitHub.', shape: 'waiting' as const }] : []),
        ...(previewNotice && (offer.review || offer.end === 'merged') ? [previewNotice] : []),
      ]

  const renderFile = (file: PrData['files'][number], index: number, diff: ParsedDiff, sourceLines?: DiffLine[]) => (
    <FileDiff
      key={file.path}
      index={index}
      file={file}
      parsed={diff}
      sourceLines={sourceLines}
      again={sourceLines ? stepFiles?.get(file.path)?.again : undefined}
      sourceHtml={sourceLines ? contextSources.get(file.path)?.html : undefined}
      source={fileSourceRef}
      repoFiles={repoFiles}
      explain={sourceLines ? explainFor(file.path, diff) : undefined}
      viewed={viewedOf(viewed, file.path)}
      drill={sourceLines || inFiles ? drill : undefined}
      flash={flash?.path === file.path ? flash : undefined}
      drag={
        drag?.path === file.path
          ? { from: Math.min(drag.anchor, drag.head), to: Math.max(drag.anchor, drag.head), mode: drag.mode }
          : null
      }
      collapsedOverride={collapseOverrides[file.path]}
      onToggleCollapse={toggleCollapse}
      onDragStart={startDrag}
      onMark={mark}
      commentThreads={commentThreadsByPath.get(file.path)}
      cycleCount={review.state.cycles.length}
      replyingId={review.replyingId}
      onAskNow={askOnComment}
      onQueue={review.queueOnComment}
      onComment={addLineComment}
      onEditComment={review.editComment}
      onDeleteComment={review.deleteComment}
      threads={threadsByPath.get(file.path)}
      askingId={review.askingId}
      startingAskId={review.startingAskId}
      askFailure={review.askFailure}
      startingNote={review.startingNote}
      onAsk={askAboutLine}
      onFollowUp={review.followUp}
      onDeleteThread={review.deleteThread}
    />
  )

  const toOrchestrator = useToOrchestratorFor(prKey)
  const carryControl = useMemo(
    () => (data ? { ownNumber: data.ref.number, busyFor: review.carryingTo, carry: (thread: CommentThread, number: number) => void review.carryToPr(thread, number) } : null),
    [data, review.carryingTo, review.carryToPr],
  )

  const commands = [...moreItems.flat().filter((entry) => !entry.confirm), ...(data && review.loaded ? [...(offer.review ? [item('reorder', 'Prepare the review again', () => setAskingReason(true))] : []), item('full-screen', 'Full screen', toggleFocus)] : [])].map((entry) => ({ id: `this-${entry.id}`, title: String(entry.label), words: 'this pull request pr', detail: 'This pull request', run: () => void entry.run(), rank: 0 }))
  const onTheSide = useMemo(() => new Set(review.side.entries.flatMap((entry) => (entry.about && (entry.status === 'queued' || entry.status === 'running') ? [entry.about] : []))), [review.side.entries])
  const verbs = useMemo<Verbs>(
    () => ({
      addSuggestion: review.addSuggestion,
      addFromQuestion: (thread, text) => addComment({ sectionId: thread.sectionId ?? null, path: thread.path || null, lineKey: thread.lineKey || null, lineLabel: thread.lineLabel, excerpt: thread.excerpt, text }),
    }),
    [review.addSuggestion, addComment],
  )
  const threadActions = useMemo(() => ({ stop: review.stopAnswer, remove: review.removeMessage }), [review.stopAnswer, review.removeMessage])

  return (
    <OfferProvider value={offer}>
    <CollapseProvider scope={prKey}>
    <QueueProvider value={review.queue}>
    <SideProvider value={onTheSide}>
    <ThreadActionsProvider value={threadActions}>
    <VerbsProvider value={verbs}>
    <CarryProvider value={carryControl}>
    <ToOrchestratorProvider value={toOrchestrator}>
    <div className={`app${drag ? ' dragging' : ''}${loading ? ' loading' : ''}${focus ? ' app-focus' : ''}${changesFocus ? ' app-focus-changes' : ''}`}>
      <SoloBar crumbs={[{ label: 'Work', href: placeLink('work') }, ...(hubProject ? [{ label: hubProject.title, title: `${hubProject.title} (${hubProject.ticket})`, href: itemLink(`feature:${hubProject.ticket}`) }] : [])]} commands={commands} pin={data ? prKey : null} />

      {!data &&
        failures.map((problem) => (
          <div key={problem.id} className="banner banner-error">
            {problem.label}: {problem.sub}{' '}
            {problem.actions?.map((action) => (
              <ActionButton key={action.label} className="link-button" onClick={() => action.run()}>
                {action.label}
              </ActionButton>
            ))}
          </div>
        ))}
      {!data && !error && loading && (
        <div className="sf pr-loading">
          <Loading>Loading the PR from GitHub…</Loading>
        </div>
      )}
      {!data && !error && !loading && (
        <div className="empty">Enter a PR to start. Click or drag over the line numbers to mark lines viewed.</div>
      )}

      {shownTicket && <TicketDialog id={shownTicket} project={hubProject?.ticket ?? null} onClose={() => setShownTicket(null)} />}
      {data && (
        <div className={tab === 'claude' && claudeView === 'chat' ? 'page page-console' : 'page'}>
          <ConversationKeys active={tab === 'changes'} overLine={overCommentLine} />
          <PrTop data={data} crumbs={crumbs} tickets={prTickets} onTicket={setShownTicket}>
            <SessionChip
              review={review}
              branch={data.pr.headRef}
              prRef={prKey}
              project={hub ? (hubProject?.ticket ?? null) : hubFailure ? null : undefined}
              open={sessionOpen}
              onOpen={setSessionOpen}
              sideRun={walkthrough.running ? 'writing the walkthrough' : null}
            />
            <TrackPr prRef={prKey} />
            <DeployChip prRef={prKey} />
            <MoreMenu groups={moreItems} conversations={conversationCount} />
          </PrTop>
          <div className="pr-bar">
            <div className="sf pr-tabs">
              <Segmented
                label="Tabs"
                choices={[
                  { value: 'changes', label: 'Changes' },
                  { value: 'claude', label: 'Claude' },
                  { value: 'github', label: 'GitHub' },
                  { value: 'walkthrough', label: walkthrough.news === 'ready' && tab !== 'walkthrough' ? 'Walkthrough · ready' : 'Walkthrough' },
                  ...(hasPreviewTab ? [{ value: 'preview' as const, label: previewTest.view ? previewTabLabel(previewTest.view, data.pr.headSha) : 'Preview test' }] : []),
                ]}
                value={tab}
                onChange={(next) => switchTab(next, next === 'claude' ? 'chat' : undefined)}
              />
              {walkthrough.running && <span className="sf-muted">Writing the walkthrough page…</span>}
              {newAnswerList.length > 0 && (
                <button type="button" className="sf-btn ghost pr-new-answers" onClick={goToNextAnswer} title="Opens the next question with an answer you have not seen">
                  <AnswerDot mark="new" />
                  {newAnswerList.length === 1 ? '1 new answer' : `${newAnswerList.length} new answers`}
                </button>
              )}
              {canFocus && (
                <button className="icon-button" onClick={toggleFocus} title={`Full screen${keyHint('fullScreen')}`} aria-label="Full screen">
                  <ScreenFullIcon size={16} />
                </button>
              )}
            </div>
            <StateBar
              state={review.loaded ? shownState : null}
              notices={notices}
              progress={offer.review && data.files.length > 0 ? readProgress : null}
              onAction={(id) => BAR_ACTIONS[id]()}
              open={moreOpen}
              onOpen={setMoreOpen}
            />
          </div>
          {stoppedUpdate && !review.busy && (barState?.id === 'update-stopped' || conflictShown) && <WhatHappened stopped={stoppedUpdate} isShown={conflictShown} />}
          {focus && (
            <button className="pr-focus-float" onClick={toggleFocus} title={`Leave full screen${keyHint('leaveFullScreen', 'fullScreen')}`} aria-label="Leave full screen" aria-pressed>
              <ScreenNormalIcon size={16} />
            </button>
          )}
          {mergeFormOpen && mergeEntry && <MergeAnswer note={mergeEntry.lastFix ?? mergeEntry.note} decision={mergeEntry.decision ?? null} onRetry={retryMerge} onCommitPastHook={(tree) => saying(merges.commitPastHook(ref, tree))} onClose={() => setAnsweringMerge(false)} />}

          <div hidden={tab !== 'github'}>
            <PrMeta data={data} />
            <Conversation data={data} items={timeline} error={timelineError} />
          </div>

          {tab === 'claude' && <ClaudeViews view={claudeView} rounds={review.state.cycles.length} onView={setClaudeView} />}
          {tab === 'claude' && claudeView === 'cycles' && (
            <CyclesTab
              review={review}
              pr={prKey}
              onReply={(text) => {
                writeDraft(draftId('console'), text)
                switchTab('claude', 'chat')
              }}
            />
          )}
          {tab === 'claude' && claudeView === 'ordering' && (
            <div className="cycles">
              <OrderHistory entries={review.orderLog} pr={prKey} activeRunId={orderRunning ? (review.run?.id ?? null) : null} onStop={review.stop} onClose={review.closeOrder} />
            </div>
          )}
          {tab === 'walkthrough' && <ExplainTab data={data} walkthrough={walkthrough} worktreePath={review.worktreePath} focus={explainFocus} onToggleFocus={toggleExplainFocus} />}

          {tab === 'preview' && (
            <>
              <NoPreviewTest control={previewTest} canStart={offer.review && !mergeQueued} onStart={testOnPreview} />
            <PreviewTestCard
              refKey={formatPrRef(data.ref)}
              control={previewTest}
              mine={isMine}
              onMerge={approveAndMerge}
              merge={prFacts ? mergeStageOf(prFacts) : null}
              headSha={data.pr.headSha}
              onAddToReview={(text) => askFor('From the preview test', text)}
              asked={askedTexts}
            />
            </>
          )}

          {tab === 'claude' && claudeView === 'chat' && (
            <ConsoleTab review={review} pr={prKey} onBack={() => switchTab(beforeClaude.current)} focus={consoleFocus} onToggleFocus={toggleExplainFocus} />
          )}

          <div className={`layout${sideHidden ? ' layout-wide' : ''}`} hidden={tab !== 'changes'}>
            {sidebarCollapsed && (!focus || changesFocus) && (
              <button className="sidebar-expand" onClick={toggleSidebar} title={`Show sidebar${keyHint('sidebar')}`} aria-label="Show sidebar">
                <SidebarCollapseIcon size={16} />
                <span className="sidebar-words">{filesMode === 'files' ? `Files (${data.files.length})` : sections ? `Steps (${walked.length})` : 'Steps and files'}</span>
              </button>
            )}
            <div className="sidebar" hidden={sideHidden}>
              <div className="sidebar-top">
                <div className="sf mode-switch">
                  <Segmented
                    label="Steps or files"
                    choices={[
                      { value: 'review', label: 'Steps' },
                      { value: 'files', label: 'Files' },
                    ]}
                    value={filesMode}
                    onChange={(mode) => (mode === 'review' ? enterReview() : setFilesMode('files'))}
                  />
                </div>
                <button className="icon-button" onClick={toggleSidebar} title={`Hide sidebar${keyHint('sidebar')}`} aria-label="Hide sidebar">
                  <SidebarExpandIcon size={16} />
                </button>
              </div>
              {filesMode === 'files' ? (
                <FileTree files={data.files} progress={progress} onSelect={selectFile} answers={answersByPath} />
              ) : (
                <ReviewSidebar
                  review={review}
                  progressOf={sectionProgressOf}
                  expectedOrderMs={expectedOrderMs}
                  hasOrderHistory={orderDurations.length > 0}
                  onPick={pickStep}
                  typeIndex={typeIndexState}
                  steps={steps}
                  later={later}
                  inNoStep={offer.review ? 0 : linesInNoStep(sections ?? [], parsed, viewed)}
                  onFiles={() => setFilesMode('files')}
                  left={totalLines - doneLines}
                />
              )}
            </div>
            <main>
              {offer.review && !focus && !(review.busy && review.run?.kind === 'review') && (openAsks > 0 || !review.cycle?.sections || review.cycle.carried === true) && claudeReplies}
              {section && scoped && sections && (
                <SectionView
                  review={review}
                  section={section}
                  ancestors={ancestorsOf(sections, section.id)}
                  position={walkPosition}
                  stepsDone={stepsDone}
                  count={walked.length}
                  progress={sectionProgressOf(section.id)}
                  onStep={stepSection}
                  onMarkViewed={markSectionViewed}
                  back={backTarget ? { title: backTarget.title, onBack: goBack } : null}
                  fields={fieldsControl}
                  isLater={later.has(section.id)}
                  walkInHead={focus || !walksInBar(barState) || stripOf(barState, notices).lead?.state === undefined}
                  showsCount={focus}
                  travel={{ back: historyNow.cursor > 0, forward: historyNow.cursor < historyNow.entries.length - 1, go: travel }}
                >
                  <StepTagLine steps={steps} id={section.id} />
                  {data.files.map((file, index) => {
                    const diff = scoped.get(file.path)
                    return diff && (offer.review || diff.lines.length > 0 || !file.patch) ? renderFile(file, index, diff, parsed.get(file.path)?.lines) : null
                  })}
                  {[...scoped]
                    .filter(([path]) => !data.files.some((file) => file.path === path))
                    .map(([path, diff], extra) =>
                      renderFile({ path, previousPath: null, status: 'unchanged', additions: 0, deletions: 0, patch: null }, data.files.length + extra, diff, []),
                    )}
                  {[...(stepFiles ?? [])].some(([, built]) => built.waitsForSource) && <div className="muted step-reading">Reading the rest of the function…</div>}
                </SectionView>
              )}
              {filesMode === 'review' && review.loaded && !section && (
                <div className="pr-unordered">
                  {unorderedText(data.pr.changedFiles, totalLines - doneLines, offer.end)}
                </div>
              )}
              {showsFiles &&
                (shouldLazyLoad(data.files.length)
                  ? treeOrder(data.files).map((index) => {
                      const file = data.files[index]
                      const diff = parsed.get(file.path)!
                      const collapsed = collapseOverrides[file.path] ?? viewedOf(viewed, file.path).size >= diff.lines.length
                      return (
                        <LazyFile key={file.path} index={index} path={file.path} height={estimateFileHeight(diff.lines.length, collapsed)}>
                          {() => renderFile(file, index, diff)}
                        </LazyFile>
                      )
                    })
                  : treeOrder(data.files).map((index) => renderFile(data.files[index], index, parsed.get(data.files[index].path)!)))}
            </main>
          </div>
        </div>
      )}

      {drillMenu && (
        <div className="menu-backdrop" onClick={() => setDrillMenu(null)}>
          <div
            className="menu"
            style={{ left: Math.max(8, Math.min(drillMenu.x, window.innerWidth - 660)), top: Math.min(drillMenu.y, window.innerHeight * 0.5 - 16) }}
          >
            <div className="menu-title">{drillMenu.title}</div>
            {drillMenu.groups.map((group) => (
              <Fragment key={group.heading ?? 'all'}>
                {group.heading && (
                  <div className="menu-group">
                    {group.heading} · {group.items.length}
                  </div>
                )}
                {group.items.map((item, position) => (
                  <button
                    key={position}
                    onClick={(event) => {
                      event.stopPropagation()
                      drill?.openItem(item, drillMenu.title)
                    }}
                  >
                    <span className="menu-label">
                      {item.label} <span className="muted">· {item.sub}</span>
                    </span>
                    {item.code && <span className="menu-code">{item.code}</span>}
                  </button>
                ))}
              </Fragment>
            ))}
          </div>
        </div>
      )}

      {peek && <PeekSource peek={peek} source={fileSourceRef} onClose={() => setPeek(null)} />}

      {askingReason && offer.review && (
        <ReorderSheet
          hasOrder={Boolean(review.cycle?.sections)}
          firstOrder={lastOwnOrder?.mode === 'repair' && lastOwnOrder.kept !== 'first'}
          overshot={overshot}
          start={orderIsStale ? 'new-lines' : 'everything'}
          onReorder={reorder}
          onClose={() => setAskingReason(false)}
        />
      )}

      <FindBar />

      {toast && (
        <div className="toast" key={toast.id} ref={toastBox}>
          {toast.message}
          {toast.undo && (
            <ActionButton
              onClick={async () => {
                await toast.undo?.()
              }}
            >
              Undo
            </ActionButton>
          )}
        </div>
      )}
    </div>
    </ToOrchestratorProvider>
    </CarryProvider>
    </VerbsProvider>
    </ThreadActionsProvider>
    </SideProvider>
    </QueueProvider>
    </CollapseProvider>
    </OfferProvider>
  )
}

const PR_TONE: Record<string, Tone> = { open: 'moving', merged: 'done', closed: 'stopped' }

const PrMeta = ({ data }: { data: PrData }) => (
  <div className="sf pr-meta">
    <span className="state">
      <Pill tone={PR_TONE[data.pr.state]}>{data.pr.state}</Pill>
    </span>
    <span>
      <strong>{data.pr.author.login}</strong> {data.pr.state === 'merged' ? 'merged' : 'wants to merge'} {data.pr.commits} commit{data.pr.commits === 1 ? '' : 's'} into <span className="branch">{data.pr.baseRef}</span> from{' '}
      <span className="branch">{data.pr.headRef}</span> · <span className="add">+{data.pr.additions}</span> <span className="del">-{data.pr.deletions}</span>
    </span>
  </div>
)

const hoveredChangedRow = () => document.querySelector<HTMLElement>('.diff-row.diff-add:hover, .diff-row.diff-del:hover')

const overCommentLine = () => Boolean(hoveredChangedRow()?.querySelector('.add-comment'))

const useLineKeys = (active: boolean) => {
  useEffect(() => {
    if (!active) return
    const onKey = (event: KeyboardEvent) => {
      const selector = keyPressed('commentLine', event) || keyPressed('askLine', event) ? '.add-comment' : null
      if (!selector || document.querySelector('.menu-backdrop, .dialog-backdrop')) return
      const button = hoveredChangedRow()?.querySelector<HTMLElement>(selector)
      if (!button) return
      event.preventDefault()
      button.click()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [active])
}
