import { clearNotice, setNotice } from './lib/notices'
import { findingLine, mergeFindings, productionUsesOf } from './lib/builderCheck'
import {
  GearIcon,
  ChevronDownIcon,
  ChevronUpIcon,
  SidebarCollapseIcon,
  SidebarExpandIcon,
  ChecklistIcon,
  CommentIcon,
  BookIcon,
  TerminalIcon,
  CommentDiscussionIcon,
  FileDiffIcon,
  GitMergeIcon,
  GitPullRequestClosedIcon,
  GitPullRequestDraftIcon,
  GitPullRequestIcon,
  ScreenFullIcon,
  ScreenNormalIcon,
} from '@primer/octicons-react'
import { type FormEvent, Fragment, type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { applyBuilderSkip, type PrData, saveViewed, type SkipFile } from './api'
import { SkipBanner } from './components/SkipBanner'
import { useMergeQueue } from './lib/mergeQueue'
import { PrActions, type PrAction } from './components/PrActions'
import { ActionButton } from './components/ActionButton'
import { TicketDialog } from './hub/TicketDialog'
import { ticketsOfPr } from './hub/hub'
import { cachedConversation, cachedPr, loadConversation, loadPr, rememberViewed, sameDiff, sameViewed } from './lib/prCache'
import { CollapseProvider, useCollapse } from './components/Collapse'
import { ConsoleTab } from './components/ConsoleTab'
import { Conversation } from './components/Conversation'
import { CyclesTab } from './components/CyclesTab'
import { type Peek, PeekSource } from './components/PeekSource'
import { type DragMode, type DrillClick, type DrillControl, FileDiff } from './components/FileDiff'
import { FileTree } from './components/FileTree'
import { FindBar } from './components/FindBar'
import { ExplainTab } from './components/ExplainTab'
import { useExplain } from './review/useExplain'
import { placeInQueue, QueueProvider } from './review/queue'
import { Crumbs, Drawer, DrawerToggle, PageArrows } from './hub/Chrome'
import { nextUp, prLink, projectLink } from './hub/hub'
import { refreshHub, refreshHubWhenBehind, useHub } from './hub/useHub'
import { ReviewSidebar } from './components/ReviewSidebar'
import { ClaudeReplies } from './components/ClaudeReplies'
import type { ReplyRow } from './review/threads'
import { ReviewStatus } from './components/ReviewStatus'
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
import { CarryProvider } from './review/carry'
import type { CommentThread } from './review/threads'
import { useFileSources } from './components/useFileSources'
import { goReturnTypes, narrowByReceiver, receiverTypeOf } from './review/receiver'
import { describeElsewhere, drillableNames, fieldNamesDeclaredIn, implementationsOf, implementsNotes, namesDeclaredOutside, interfacesOf, targetsOfUse, useAt, usesOfDeclaration, useTypeIndex } from './review/typeIndex'
import { LazyFile } from './components/LazyFile'
import { estimateFileHeight, shouldLazyLoad } from './lib/lazyFiles'
import { SettingsDialog } from './components/SettingsDialog'
import { clickMatches, keyHint, keyPressed, useSettings } from './lib/settings'
import { formatDuration, median, useElapsed } from './lib/duration'
import { ReasonDialog } from './components/ReasonDialog'
import { EXPLAIN_KIND, explainKey, FIELDS_KIND } from './review/types'
import { useReview } from './review/useReview'
import { type DiffLine, type ParsedDiff, parsePatch } from './lib/diff'
import { formatPrRef } from './lib/prRef'
import { countComments, type TimelineItem } from './lib/timeline'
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

type Tab = 'conversation' | 'files' | 'cycles' | 'explain' | 'console'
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
}

const STICKY_TOP = 88
const HEAD_OPEN_KEY = 'pr-review.head-open'

const readHeadOpen = () => {
  try {
    return window.localStorage.getItem(HEAD_OPEN_KEY) === '1'
  } catch {
    return false
  }
}
const DEFAULT_ORDER_MS = 6 * 60 * 1000
const NO_NAMES: ReadonlySet<string> = new Set()
const ANY_IDENTIFIER = /\b([A-Za-z_]\w*)\b/g
const MAX_STEP_HISTORY = 100
const ASK_CONTEXT_LINES = 10
const MAX_UNDO = 50
const TOAST_MS = 6000

const STATE_ICON: Record<string, ReactNode> = {
  open: <GitPullRequestIcon size={16} />,
  draft: <GitPullRequestDraftIcon size={16} />,
  merged: <GitMergeIcon size={16} />,
  closed: <GitPullRequestClosedIcon size={16} />,
}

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
const TABS: readonly Tab[] = ['conversation', 'files', 'cycles', 'explain', 'console']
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

const lastTabOf = (pr: string): Tab | null => {
  const remembered = readLastTabs()[pr]
  return TABS.find((tab) => tab === remembered) ?? null
}

const rememberTab = (pr: string, tab: Tab) => {
  const { [pr]: _previous, ...others } = readLastTabs()
  const kept = Object.entries(others).slice(-(LAST_TAB_PRS - 1))
  try {
    window.localStorage.setItem(LAST_TAB_KEY, JSON.stringify(Object.fromEntries([...kept, [pr, tab]])))
  } catch {
    return
  }
}

const DRAFTS_KEY = 'pr-review.console-drafts'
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

const readDrafts = (): Record<string, string> => {
  try {
    const stored: unknown = JSON.parse(window.localStorage.getItem(DRAFTS_KEY) ?? '{}')
    return typeof stored === 'object' && stored !== null ? (stored as Record<string, string>) : {}
  } catch {
    return {}
  }
}

const withDraft = (drafts: Record<string, string>, pr: string, text: string): Record<string, string> => {
  const { [pr]: _previous, ...others } = drafts
  return text === '' ? others : { ...others, [pr]: text }
}

const initialTab = (): Tab => TABS.find((tab) => tab === query().get('tab')) ?? lastTabOf(initialInput()) ?? 'files'

const initialMode = (): FilesMode => (query().get('view') === 'review' ? 'review' : 'files')
const initialStep = (): number | null => {
  const step = Number(query().get('step'))
  return Number.isInteger(step) && step > 0 ? step : null
}

const SIDEBAR_KEY = 'pr-review.sidebar-collapsed'
const readSidebarCollapsed = () => {
  try {
    return window.localStorage.getItem(SIDEBAR_KEY) === '1'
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

const writeUrl = (pr: string, tab: Tab, mode: FilesMode, step: number | null) => {
  const params = new URLSearchParams({ pr, tab })
  if (mode === 'review') params.set('view', 'review')
  if (mode === 'review' && step !== null) params.set('step', String(step))
  window.history.replaceState(window.history.state, '', `?${params}`)
}

const scrollToStepTop = () => {
  const main = document.querySelector<HTMLElement>('.layout main')
  const stickyTop = document.querySelector('.app-focus') ? 0 : STICKY_TOP
  if (main) window.scrollTo(0, main.getBoundingClientRect().top + window.scrollY - stickyTop)
}

export const App = () => {
  const [input, setInput] = useState(initialInput)
  const [tab, setTab] = useState<Tab>(initialTab)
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
  const [error, setError] = useState<string | null>(null)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [collapseOverrides, setCollapseOverrides] = useState<Record<string, boolean>>({})
  const [drag, setDrag] = useState<Drag | null>(null)
  const [toast, setToast] = useState<Toast | null>(null)
  const [filesMode, setFilesMode] = useState<FilesMode>(initialMode)
  const [sidebarCollapsed, setSidebarCollapsed] = useState(readSidebarCollapsed)
  const pendingStep = useRef<number | null>(initialStep())
  const positionedFor = useRef<string | null>(null)
  const [drafts, setDrafts] = useState(readDrafts)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [focusWanted, setFocusWanted] = useState(storedFullScreen)
  useEffect(() => rememberFullScreen(focusWanted), [focusWanted])
  const [headOpen, setHeadOpen] = useState(readHeadOpen)
  const toggleHead = () =>
    setHeadOpen((open) => {
      try {
        window.localStorage.setItem(HEAD_OPEN_KEY, open ? '0' : '1')
      } catch {
        return !open
      }
      return !open
    })
  const [askingReason, setAskingReason] = useState(false)
  const stepHistory = useRef<StepHistory>(EMPTY_STEP_HISTORY)
  const arrivingByDrill = useRef(false)
  const arrivingAtLine = useRef<StepLine | null>(null)
  const drillOrigin = useRef<StepLine | null>(null)
  const skipHistoryOnce = useRef(false)
  const [, setHistoryVersion] = useState(0)
  const { settings, toggle: toggleSetting, setClickKey } = useSettings()

  const viewedRef = useRef<ViewedState>({})
  const dataRef = useRef<PrData | null>(null)
  const dragRef = useRef<Drag | null>(null)
  const undoStack = useRef<ViewedState[]>([])
  const saveQueue = useRef<Promise<unknown>>(Promise.resolve())
  const loadSeq = useRef(0)
  const loadingRef = useRef(false)
  const tabRef = useRef(tab)
  const beforeConsole = useRef<Tab>('files')
  const scrollByTab = useRef<Record<Tab, number>>({ conversation: 0, files: 0, cycles: 0, explain: 0, console: 0 })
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
        tabRef.current = lastTabOf(canonical) ?? 'files'
        setTab(tabRef.current)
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
      setInput(canonical)
      document.title = `${loaded.pr.title} #${loaded.ref.number}`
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

  const commit = useCallback((next: ViewedState, message: string, recordUndo: boolean) => {
    const current = dataRef.current
    if (!current) return
    if (recordUndo) undoStack.current = [...undoStack.current.slice(-MAX_UNDO + 1), viewedRef.current]
    viewedRef.current = next
    setViewedState(next)
    setToast({ id: Date.now(), message })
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
    const timer = window.setTimeout(() => setToast(null), TOAST_MS)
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

  const switchTab = (next: Tab) => {
    if (next === tabRef.current) return
    scrollByTab.current[tabRef.current] = window.scrollY
    if (tabRef.current !== 'console') beforeConsole.current = tabRef.current
    tabRef.current = next
    setTab(next)
    window.requestAnimationFrame(() => window.scrollTo(0, scrollByTab.current[next]))
  }

  const onSubmit = (event: FormEvent) => {
    event.preventDefault()
    void load(input)
  }

  const progress = useMemo(
    () =>
      (data?.files ?? []).map((file) => progressOf(parsed.get(file.path)?.lines ?? [], viewedOf(viewed, file.path))),
    [data, parsed, viewed],
  )
  const totalLines = progress.reduce((sum, item) => sum + item.total, 0)
  const doneLines = progress.reduce((sum, item) => sum + item.done, 0)
  const doneFiles = progress.filter((item) => item.done === item.total).length

  const switchTabRef = useRef(switchTab)
  switchTabRef.current = switchTab
  const reloadCurrent = useCallback(() => {
    if (dataRef.current) void load(formatPrRef(dataRef.current.ref))
  }, [load])
  const showCycles = useCallback(() => switchTabRef.current('cycles'), [])
  const stackedBranchesRef = useRef<string[]>([])
  const typesFirstRef = useRef(settings.typesFirst)
  typesFirstRef.current = settings.typesFirst
  const review = useReview({ data, parsed, viewedRef, reload: reloadCurrent, prFresh: !loading && !refreshing, onReviewAnswered: showCycles, stackedBranchesRef, typesFirstRef })
  const explain = useExplain(data, tab === 'explain')
  const { sections, addComment } = review
  const section = filesMode === 'review' ? review.section : null
  const stepsDone = useMemo(
    () =>
      (sections ?? []).filter((candidate) => {
        const progress = sectionProgress(candidate, parsed, viewed)
        return progress.done === progress.total
      }).length,
    [sections, parsed, viewed],
  )
  const sectionPosition = section && sections ? sections.findIndex((candidate) => candidate.id === section.id) : -1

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
        return done < total
      }) ?? null,
    [sections],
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
    if (tab !== 'files') return
    const onKey = (event: KeyboardEvent) => {
      if (!keyPressed('sidebar', event) || document.querySelector('.menu-backdrop, .dialog-backdrop, .app-focus:not(.app-focus-files)')) return
      event.preventDefault()
      setSidebarCollapsed((collapsed) => {
        rememberSidebarCollapsed(!collapsed)
        return !collapsed
      })
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [tab])

  const reviewKey = data && sections ? `${formatPrRef(data.ref)}#${review.cycle?.number ?? 0}` : null
  useEffect(() => {
    if (!reviewKey || !sections || positionedFor.current === reviewKey) return
    const isFirstPositioning = positionedFor.current === null
    positionedFor.current = reviewKey
    const fromUrl = isFirstPositioning && pendingStep.current !== null ? sections[pendingStep.current - 1] : undefined
    pendingStep.current = null
    const target = fromUrl ?? (isFirstPositioning ? firstUnviewedSection() : null)
    if (target && target.id !== review.section?.id) {
      skipHistoryOnce.current = true
      review.selectSection(target.id)
    }
  }, [reviewKey, sections, firstUnviewedSection, review.selectSection, review.section])

  useEffect(() => {
    if (!data) return
    const stillLoadingStep = pendingStep.current !== null
    const step = stillLoadingStep ? pendingStep.current : sectionPosition >= 0 ? sectionPosition + 1 : null
    writeUrl(formatPrRef(data.ref), tab, filesMode, step)
    rememberTab(formatPrRef(data.ref), tab)
  }, [data, tab, filesMode, sectionPosition])

  const stepSection = useCallback(
    (delta: number) => {
      const target = sections?.[sectionPosition + delta]
      if (!target) return
      review.selectSection(target.id)
      scrollToStepTop()
    },
    [sections, sectionPosition, review.selectSection],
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
    const files = [...parsed.keys()].filter((path) => path.endsWith('.go')).sort()
    return files.length > 0 ? { ref: formatPrRef(data.ref), worktree: indexWorktree, headSha: data.pr.headSha, files } : null
  }, [data, indexWorktree, parsed])
  const typeIndexState = useTypeIndex(indexWanted)
  const builderNoticeFor = data?.builderChecks ? formatPrRef(data.ref) : null
  const builderProblems = useMemo(() => {
    if (!data?.builderChecks) return []
    const addedLines = (path: string) => new Set((parsed.get(path)?.lines ?? []).filter((line) => line.kind === 'add' && line.newNo !== null).map((line) => line.newNo as number))
    const typed = typeIndexState.index ? productionUsesOf([...typeIndexState.index.byLine.values()].flat(), addedLines) : []
    return mergeFindings(data.builderFindings ?? [], typed)
  }, [data, parsed, typeIndexState.index])
  useEffect(() => {
    if (!builderNoticeFor) return
    const id = `builders:${builderNoticeFor}`
    if (builderProblems.length === 0) return clearNotice(id)
    setNotice({
      id,
      level: 'warning',
      title: `A builder is used in production code in ${builderNoticeFor.slice(builderNoticeFor.indexOf('#'))}: ${builderProblems.length} place${builderProblems.length === 1 ? '' : 's'}`,
      text: findingLine(builderProblems[0]),
      detail: [...builderProblems.slice(1, 8).map(findingLine), builderProblems.length > 8 ? `and ${builderProblems.length - 8} more` : ''].filter(Boolean).join('\n'),
    })
    return () => clearNotice(id)
  }, [builderNoticeFor, builderProblems])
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
  const inFiles = filesMode === 'files'
  const drill = useMemo(() => {
    if (inFiles ? !drillable : !symbols || !sections || sectionIdNow === null) return undefined
    const steps = inFiles ? [] : (sections ?? [])
    const names: NonNullable<typeof symbols> = symbols ?? new Map()
    const pattern = symbolPattern([...names.keys()]) ?? (drillable ? ANY_IDENTIFIER : null)
    if (!pattern) return undefined
    const declaredNames: ReadonlySet<string> = new Set(names.keys())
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
        : { label, sub: parsed.has(file) ? 'in no step of this order · opens a peek' : 'not changed in this PR · opens a peek', peek: { path: file, line } }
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
      patternFor: (path: string) => (drillable && path.endsWith('.go') ? ANY_IDENTIFIER : pattern),
      noteAt: (path: string, newNo: number | null) => (newNo === null ? undefined : methodNotes?.get(`${path}|${newNo}`)),
      outsideAt: (path: string, newNo: number | null) => (newNo === null ? null : (outsideNames?.get(`${path}|${newNo}`) ?? null)),
      namesAt: (path: string, newNo: number | null, text: string) => {
        if (!drillable || !path.endsWith('.go')) return inFiles ? NO_NAMES : null
        if (newNo === null) return declaredNames
        const declared = declarationOf(text)?.name
        const used = drillable.get(`${path}|${newNo}`)
        return declared ? new Set([...(used ?? []), declared]) : (used ?? NO_NAMES)
      },
      wants: (event: Parameters<typeof clickMatches>[1]) =>
        clickMatches(settings.drillKey, event) ? ('declaration' as const) : clickMatches(settings.usesKey, event) ? ('uses' as const) : null,
      onDrill: (click: DrillClick) => {
        const { name, at, qualifier, path, line, column } = click
        drillOrigin.current = line ? { path, key: line.key } : null
        const known = typeIndex && line ? useAt(typeIndex, path, line.newNo, name, column) : null
        const declaredOnThisLine =
          !known && line !== null && (declarationOf(line.text)?.name === name || (typeIndex !== null && line.newNo !== null && usesOfDeclaration(typeIndex, path, line.newNo, name).length > 0))
        if (declaredOnThisLine) return control.onUses(click)
        if (known) {
          const implementations = typeIndex && known.defFile && known.defLine ? implementationsOf(typeIndex, known.defFile, known.defLine, name) : []
          if (implementations.length > 0 && known.defFile && known.defLine) {
            return setDrillMenu({
              ...at,
              title: `${name} is called through the interface ${implementations[0].iface}`,
              groups: [
                { heading: 'Interface method', items: [placeItem(known.defFile, known.defLine, `${implementations[0].iface}.${name}`)] },
                { heading: 'Implemented in this PR by', items: implementations.map((impl) => placeItem(impl.file, impl.line, `${impl.recv}.${name} · ${fileOf(impl.file)}:${impl.line}`)) },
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
            return setPeek({ path: known.defFile, line: known.defLine, title: name, note: 'changed in this PR, already viewed, in no step of this order' })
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
            : !known && typeIndex && path.endsWith('.go') && line?.newNo && (declaredHere?.name === name || usesOfDeclaration(typeIndex, path, line.newNo, name).length > 0)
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
        const interfaces = typeIndex && declaration ? interfacesOf(typeIndex, declaration.file, declaration.line, name) : []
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
    if (tab !== 'files') return
    const onKey = (event: KeyboardEvent) => {
      const direction = keyPressed('stepBack', event, 'never') ? -1 : keyPressed('stepForward', event, 'never') ? 1 : 0
      if (direction === 0) return
      event.preventDefault()
      if (filesMode === 'review') travel(direction)
      else travelInFiles(direction)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [filesMode, tab, travel])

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
      commit(next, `Marked section "${section.title}" as viewed`, true)
    }
    stepSection(1)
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
    (path: string, line: DiffLine, text: string) => {
      const shown = scopedRef.current?.get(path)?.lines ?? []
      const at = shown.findIndex((candidate) => candidate.key === line.key)
      const context =
        at >= 0
          ? shown.slice(Math.max(0, at - ASK_CONTEXT_LINES), at + ASK_CONTEXT_LINES + 1)
          : (parsedRef.current.get(path)?.lines ?? []).filter((candidate) => Math.abs(candidate.idx - line.idx) <= ASK_CONTEXT_LINES)
      return review.ask(path, line, context, text)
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
    if (filesMode !== 'review' || tab !== 'files') return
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
  const { autoOrder, clearAutoOrder } = review
  useEffect(() => {
    if (!autoOrder || !data || data === autoOrder.from || loading || refreshing || review.busy) return
    clearAutoOrder()
    const pushed = data.pr.headSha !== autoOrder.from?.pr.headSha
    const asked = review.replies.asks.length
    if (pushed && asked > 0) {
      return setToast({
        id: Date.now(),
        message: `Claude finished cycle ${autoOrder.cycle} and asks ${asked} question${asked === 1 ? '' : 's'} — no new order until you answer. Use Generate order to order now anyway.`,
      })
    }
    setToast({ id: Date.now(), message: `Claude finished cycle ${autoOrder.cycle}${pushed ? ' and pushed — the app server orders the changes' : ' — no new commits'}` })
    if (!pushed) review.carryOrder()
  }, [autoOrder, data, loading, refreshing, review.busy, review.replies.asks.length])
  useEffect(() => {
    if (!data) return
    const base = `${data.pr.title} #${data.ref.number}`
    document.title = review.busy && review.run?.kind === 'review' ? `⏳ ${base}` : base
  }, [data, review.busy, review.run?.kind])
  const explainFocus = focusWanted && tab === 'explain' && explain.view?.page != null
  const consoleFocus = focusWanted && tab === 'console'
  const filesFocus = focusWanted && tab === 'files' && filesMode === 'files'
  const focus = filesFocus || (focusWanted && section !== null && tab === 'files') || explainFocus || consoleFocus
  const sideHidden = sidebarCollapsed || (focus && !filesFocus)
  const filesFocusTitle = filesFocus
    ? `Leave full screen${keyHint('leaveFullScreen', 'fullScreen', 'fullScreenAlt')}`
    : `Full screen: only the files and the file list${keyHint('fullScreen', 'fullScreenAlt')}`
  useLineKeys(tab === 'files')
  const toggleFocus = useCallback(() => {
    setFocusWanted((wanted) => !wanted)
    window.requestAnimationFrame(scrollToStepTop)
  }, [])
  const toggleExplainFocus = useCallback(() => setFocusWanted((wanted) => !wanted), [])
  useEffect(() => {
    if (tab !== 'files' || (!section && filesMode !== 'files')) return
    const onKey = (event: KeyboardEvent) => {
      if (document.querySelector('.menu-backdrop, .dialog-backdrop')) return
      if (keyPressed('fullScreen', event) || keyPressed('fullScreenAlt', event) || (focus && keyPressed('leaveFullScreen', event))) {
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
  const [queueing, setQueueing] = useState(false)
  const [mergeError, setMergeError] = useState<string | null>(null)
  const mergeEntry = data ? (merges.entries.find((entry) => entry.owner === data.ref.owner && entry.repo === data.ref.repo && entry.number === data.ref.number) ?? null) : null
  const isApproved = approval !== null && data !== null && approval.sha === data.pr.headSha
  const [approving, setApproving] = useState(false)
  const toggleApproval = async () => {
    setApproving(true)
    if (isApproved) await review.unapprove()
    else if (await review.approve()) setToast({ id: Date.now(), message: 'Approved at this commit' })
    await refreshHub(true)
    setApproving(false)
  }
  const [closing, setClosing] = useState(false)
  const [shownTicket, setShownTicket] = useState<string | null>(null)
  const prIsOpen = data !== null && (data.pr.state === 'open' || data.pr.state === 'draft')
  const mergeQueued = mergeEntry !== null && mergeEntry.state !== 'merged'
  const failed = (failure: unknown) => setMergeError(failure instanceof Error ? failure.message : String(failure))
  const prActions: PrAction[] = data
    ? [
        ...(mergeQueued && !isApproved
          ? [
              {
                id: 'approve',
                label: 'Approve the new changes',
                hint: 'The PR changed after you approved it, so the merge waits. This approves the current commit and lets the merge go on.',
                run: () => toggleApproval(),
              },
            ]
          : []),
        mergeQueued
          ? {
              id: 'merge',
              label: 'Cancel merge',
              hint: 'Takes this PR out of the merge queue and removes your approval',
              run: () =>
                merges
                  .cancel(formatPrRef(data.ref))
                  .then(() => (isApproved ? review.unapprove() : undefined))
                  .then(() => refreshHub(true))
                  .catch(failed),
            }
          : {
              id: 'merge',
              label: 'Approve and merge',
              hint: prIsOpen
                ? 'Approves the PR at this commit and queues it. The app server merges it (squash) into its base branch as soon as it can: parent PRs merged first, no conflicts, marked ready, checks green. It keeps going with this tab closed.'
                : 'This PR is not open',
              disabled: !prIsOpen,
              run: () => {
                setQueueing(true)
                setMergeError(null)
                return (isApproved ? Promise.resolve(true) : review.approve())
                  .then((approved) => (approved ? merges.queue(formatPrRef(data.ref)) : Promise.reject(new Error('The approval could not be saved, so the PR was not queued'))))
                  .then(() => refreshHub(true))
                  .catch(failed)
                  .finally(() => setQueueing(false))
              },
            },
        {
          id: 'close',
          label: 'Close PR',
          hint: prIsOpen ? 'Closes the PR on GitHub without merging. The branch stays. Also takes it out of the merge queue.' : 'This PR is not open',
          danger: true,
          disabled: !prIsOpen,
          confirm: `Click again to close #${data.ref.number}`,
          run: () => {
            setClosing(true)
            setMergeError(null)
            return merges
              .close(formatPrRef(data.ref))
              .then(() => {
                setToast({ id: Date.now(), message: `Closed #${data.ref.number}` })
                reloadCurrent()
                return refreshHub(true)
              })
              .catch(failed)
              .finally(() => setClosing(false))
          },
        },
      ]
    : []
  const prTickets = data ? ticketsOfPr(data.pr.title, hubProject?.prs.find((pr) => pr.number === data.ref.number)?.tickets ?? [], hubProject?.ticket ?? null) : []
  const nextPr = isApproved && hubProject ? nextUp(hubProject.prs.filter((pr) => pr.number !== data?.ref.number)) : null
  const prKey = data ? formatPrRef(data.ref) : ''
  const chatDraft = typeof drafts[prKey] === 'string' ? drafts[prKey] : ''
  const setChatDraft = (text: string) => {
    if (!prKey) return
    setDrafts(() => {
      const next = withDraft(readDrafts(), prKey, text)
      try {
        window.localStorage.setItem(DRAFTS_KEY, JSON.stringify(next))
      } catch {
        return next
      }
      return next
    })
  }
  const reviewStatus = (compact: boolean) =>
    data ? (
      <ReviewStatus
        review={review}
        headSha={data.pr.headSha}
        compact={compact}
        onReadReplies={() => switchTab('cycles')}
        onConsole={() => switchTab('console')}
        onGenerate={() => startOrdering(`After cycle ${review.lastCycle?.number ?? ''}: Claude pushed fixes`)}
      />
    ) : null
  const { carryOrder } = review
  const lastCycleNow = review.lastCycle
  const canCarry =
    data !== null && !loading && !refreshing && !review.busy && !autoOrder && !!lastCycleNow?.finishedAt && !!lastCycleNow.sections && lastCycleNow.headSha === data.pr.headSha
  useEffect(() => {
    if (canCarry) carryOrder()
  }, [canCarry, carryOrder])
  const openCycleNow = review.cycle && !review.cycle.sentAt ? review.cycle : null
  const orderIsStale =
    data !== null && !loading && !refreshing && !review.busy && !autoOrder && !!openCycleNow?.sections && openCycleNow.headSha !== data.pr.headSha
  const staleOrderKey = orderIsStale && data && openCycleNow ? `${formatPrRef(data.ref)}#${openCycleNow.number}@${data.pr.headSha}` : null
  const untouchedCarry = openCycleNow?.carried === true && openCycleNow.comments.length === 0
  const [adoptTriedFor, setAdoptTriedFor] = useState<string | null>(null)
  useEffect(() => {
    if (!staleOrderKey || adoptTriedFor === staleOrderKey || untouchedCarry) return
    if (review.adoptHead()) setToast({ id: Date.now(), message: 'New commits changed nothing that is left to review: the order is kept' })
    setAdoptTriedFor(staleOrderKey)
  }, [staleOrderKey, adoptTriedFor, untouchedCarry])
  const reorderedFor = useRef<string | null>(null)
  useEffect(() => {
    if (!staleOrderKey || !untouchedCarry || reorderedFor.current === staleOrderKey || review.replies.asks.length > 0) return
    reorderedFor.current = staleOrderKey
    setToast({ id: Date.now(), message: 'New commits landed after this order was made — ordering the changes' })
    void review.generateOrder({ typesFirst: settings.typesFirst, reason: 'New commits landed after the order was carried over' })
  }, [staleOrderKey, untouchedCarry])
  const jumpToReply = ({ thread }: ReplyRow) => {
    const { path, lineKey } = thread
    const showingStep = path && lineKey && isSourceKey(lineKey) ? sections?.find((candidate) => candidate.id === thread.sectionId && contextNumbersOf(candidate).get(path)?.has(Number(lineKey.slice(lineKey.indexOf(':') + 1)))) : undefined
    if (path && lineKey && showingStep) {
      setFilesMode('review')
      review.selectSection(showingStep.id)
      return setFlash({ path, key: lineKey, nonce: Date.now() })
    }
    if (!path || !lineKey || !parsed.get(path)?.lines.some((line) => line.key === lineKey)) {
      setToast({ id: Date.now(), message: path ? 'That line is no longer in the diff — showing the thread instead' : 'This comment is not on a line — showing the thread' })
      switchTab('cycles')
      return
    }
    const step = sections?.find((candidate) => candidate.keys[path]?.includes(lineKey))
    if (step && filesMode === 'review') review.selectSection(step.id)
    else setFilesMode('files')
    setFlash({ path, key: lineKey, nonce: Date.now() })
  }
  const skipFiles = useMemo(
    () =>
      data && skipPending.pr === formatPrRef(data.ref) && !skipHidden.includes(skipPending.pr)
        ? skipPending.files.map((file) => ({ ...file, keys: file.keys.filter((key) => !viewedOf(viewed, file.path).has(key)) })).filter((file) => file.keys.length > 0)
        : [],
    [data, skipPending, skipHidden, viewed],
  )
  const applySkip = () => {
    const lines = skipFiles.reduce((sum, file) => sum + file.keys.length, 0)
    commit(
      skipFiles.reduce((state, file) => setViewed(state, file.path, file.keys, true), viewedRef.current),
      `Marked ${lines} builder line${lines === 1 ? '' : 's'} viewed`,
      true,
    )
    void applyBuilderSkip(skipPending.pr).catch(() => undefined)
  }
  const openAsks = review.replies.asks.filter((row) => row.pending.length === 0).length
  const pendingComments = review.cycle?.comments.length ?? 0
  const showOpenAsks = () => {
    setFocusWanted(false)
    switchTab('files')
    window.setTimeout(() => document.querySelector('.claude-replies')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 80)
  }
  const claudeReplies = (
    <ClaudeReplies
      cycle={review.state.cycles.filter((entry) => entry.finishedAt !== null).slice(-1)[0]?.number ?? null}
      asks={review.replies.asks}
      leftAsIs={review.replies.leftAsIs}
      pendingCount={pendingComments}
      canSend={!review.busy && review.state.target !== null && !review.held}
      onJump={jumpToReply}
      onAnswer={review.queueOnComment}
      onAskNow={askOnComment}
      replyingId={review.replyingId}
      onEdit={review.editComment}
      onDelete={review.deleteComment}
      onSend={() => review.sendReview()}
    />
  )
  const finishedOrders = review.orderLog.filter((entry) => entry.status === 'done' && entry.durationMs !== undefined)
  const ownOrders = finishedOrders.filter((entry) => entry.pr === prKey)
  const orderDurations = (ownOrders.length > 0 ? ownOrders : finishedOrders).map((entry) => entry.durationMs ?? 0)
  const expectedOrderMs = median(orderDurations) ?? DEFAULT_ORDER_MS
  const lastOrderMs = ownOrders[ownOrders.length - 1]?.durationMs ?? null
  const lastOwnOrder = ownOrders[ownOrders.length - 1]
  const findingsLeft = lastOwnOrder?.findings?.length ?? 0
  const findingsText = `${findingsLeft} finding${findingsLeft === 1 ? '' : 's'}`
  const orderCheckNote =
    review.busy || !lastOwnOrder
      ? null
      : lastOwnOrder.kept === 'first'
        ? 'Order kept as it was before the repair.'
        : lastOwnOrder.mode === 'repair'
          ? `Order repaired after its check${lastOwnOrder.stepsBefore !== undefined ? ` (${lastOwnOrder.stepsBefore} → ${lastOwnOrder.sections} steps)` : ''}${findingsLeft > 0 ? `; ${findingsText} left (see Ordering history)` : ': clean now'}.`
          : findingsLeft > 0
            ? `Order check: ${findingsText} (see Ordering history).`
            : null
  const overshotRepairId = lastOwnOrder && repairOvershot(lastOwnOrder) ? lastOwnOrder.id : null
  const runElapsed = useElapsed(review.busy ? (review.run?.startedAt ?? null) : null)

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
      askDisabled={!review.state.target}
      onAsk={askAboutLine}
      onFollowUp={review.followUp}
      onDeleteThread={review.deleteThread}
    />
  )

  const carryControl = useMemo(
    () => (data ? { ownNumber: data.ref.number, busyFor: review.carryingTo, carry: (thread: CommentThread, number: number) => void review.carryToPr(thread, number) } : null),
    [data, review.carryingTo, review.carryToPr],
  )

  return (
    <CollapseProvider scope={prKey}>
    <QueueProvider value={review.queue}>
    <CarryProvider value={carryControl}>
    <div className={`app${drag ? ' dragging' : ''}${loading ? ' loading' : ''}${focus ? ' app-focus' : ''}${filesFocus ? ' app-focus-files' : ''}`}>
      <header className="topbar">
        <DrawerToggle />
        <PageArrows />
        <Crumbs
          crumbs={[
            { label: 'Hub', href: '?' },
            ...(hubProject ? [{ label: hubProject.ticket, href: projectLink(hubProject.ticket) }] : []),
          ]}
        />
        <form onSubmit={onSubmit}>
          <input
            value={input}
            onChange={(event) => setInput(event.target.value)}
            placeholder="PR number, owner/repo#123, or GitHub PR URL"
            autoFocus={initialInput() === ''}
            spellCheck={false}
          />
          <button type="submit" className="btn" disabled={loading}>
            {loading ? 'Loading…' : refreshing ? 'Checking…' : data ? 'Reload' : 'Load'}
          </button>
        </form>
        {data && (
          <div className="overall">
            <span>
              {doneFiles}/{data.files.length} files viewed
            </span>
            <div className="bar">
              <div style={{ width: `${totalLines ? (doneLines / totalLines) * 100 : 0}%` }} />
            </div>
            <span className="overall-lines">
              {doneLines}/{totalLines} lines viewed
            </span>
          </div>
        )}
        <button className="btn settings-toggle" onClick={() => setSettingsOpen(true)} title="Settings" aria-label="Settings">
          <GearIcon size={16} />
        </button>
        {data && <ConversationsToggle count={conversationCount} active={tab === 'files'} />}
        {data && (
          <button
            className={`btn claude-toggle${tab === 'console' ? ' claude-toggle-on' : ''}`}
            onClick={() => switchTab(tab === 'console' ? beforeConsole.current : 'console')}
            title={tab === 'console' ? 'Back to where you were' : 'Open the Claude console'}
          >
            {review.busy && <span className="spinner" />}
            Claude
            {review.busy && <span className="claude-timer">{formatDuration(runElapsed)}</span>}
          </button>
        )}
      </header>

      {error && <div className="banner banner-error">{error}</div>}
      {saveError && <div className="banner banner-error">Viewed state not saved: {saveError}</div>}
      {review.queuePaused !== null && review.queue.length > 0 && (
        <div className="banner banner-error">
          Queue paused: the last request failed ({review.queuePaused}). {review.queue.length} request{review.queue.length === 1 ? ' is' : 's are'} still
          waiting.{' '}
          <button className="link-button" onClick={review.resumeQueue}>
            Resume
          </button>{' '}
          <button className="link-button" onClick={review.clearQueue}>
            Drop them
          </button>
        </div>
      )}
      {review.error && (
        <div className="banner banner-error">
          {review.error}{' '}
          <button className="link-button" onClick={review.clearError}>
            Dismiss
          </button>
        </div>
      )}
      {!data && !error && loading && (
        <div className="empty pr-loading">
          <span className="spinner pr-loading-spinner" />
          Loading the PR from GitHub…
        </div>
      )}
      {!data && !error && !loading && (
        <div className="empty">Enter a PR to start. Click or drag over the line numbers to mark lines viewed.</div>
      )}

      {shownTicket && <TicketDialog id={shownTicket} project={hubProject?.ticket ?? null} onClose={() => setShownTicket(null)} />}
      {data && (
        <div className={tab === 'console' ? 'page page-console' : 'page'}>
          <div className={headOpen ? 'pr-head' : 'pr-head pr-head-collapsed'}>
            {(prTickets.length > 0 || nextPr || hubProject) && (
              <div className="pr-kicker">
                {prTickets.map((id) => (
                  <button className="pr-ticket" key={id} onClick={() => setShownTicket(id)} title="Read the ticket here: description, comments, and what Claude found and did">
                    {id}
                  </button>
                ))}
                {hubProject && (
                  <a className="pr-kicker-link" href={projectLink(hubProject.ticket)}>
                    {hubProject.title && hubProject.title !== hubProject.ticket ? hubProject.title : hubProject.ticket}
                  </a>
                )}
                {nextPr && (
                  <a className="pr-kicker-link" href={prLink(nextPr)}>
                    Next: #{nextPr.number}
                  </a>
                )}
              </div>
            )}
            <h1 title={headOpen ? undefined : `${data.pr.title} #${data.ref.number}`}>
              {data.pr.title}{' '}
              <a href={data.pr.url} target="_blank" rel="noreferrer">
                #{data.ref.number}
              </a>
            </h1>
            <div className="approve-row">
              {approval && !isApproved && <span className="hub-text-changed">Changed since the commit you approved ({approval.sha.slice(0, 7)})</span>}
              {!isApproved && openAsks > 0 && (
                <button className="link-button hub-text-asks" onClick={showOpenAsks} title="Show Claude's questions">
                  Claude waits for {openAsks} answer{openAsks === 1 ? '' : 's'}
                </button>
              )}
              {!isApproved && openAsks === 0 && review.replies.leftAsIs.length > 0 && (
                <span className="muted">
                  Claude left {review.replies.leftAsIs.length} comment{review.replies.leftAsIs.length === 1 ? '' : 's'} as is
                </span>
              )}
              {mergeEntry && mergeEntry.state === 'queued' && !mergeEntry.needsYou && (
                <span className="muted merge-note" title={mergeEntry.note}>
                  In the merge queue: {mergeEntry.note}
                </span>
              )}
              <PrActions busy={approving ? 'Saving…' : queueing ? 'Queueing…' : closing ? 'Closing…' : null} actions={prActions} />
              {mergeError && <span className="hub-text-changed merge-note">{mergeError}</span>}
            </div>
            <div className="pr-meta">
              <span className={`state state-${data.pr.state}`}>
                {STATE_ICON[data.pr.state]}
                {data.pr.state}
              </span>
              <span>
                <strong>{data.pr.author.login}</strong> {data.pr.state === 'merged' ? 'merged' : 'wants to merge'}{' '}
                {data.pr.commits} commit{data.pr.commits === 1 ? '' : 's'} into{' '}
                <span className="branch">{data.pr.baseRef}</span> from <span className="branch">{data.pr.headRef}</span>
              </span>
            </div>
            {mergeEntry && (mergeEntry.state === 'stopped' || mergeEntry.needsYou) && (
              <MergeStopped
                note={mergeEntry.note}
                stopped={mergeEntry.state === 'stopped'}
                onRetry={(hint) => merges.retry(formatPrRef(data.ref), hint).then(() => undefined, failed)}
              />
            )}
            <button
              className="icon-button pr-head-toggle"
              onClick={toggleHead}
              title={headOpen ? 'Collapse to one row' : 'Show the full title, author and branches'}
              aria-label={headOpen ? 'Collapse the PR header' : 'Expand the PR header'}
              aria-expanded={headOpen}
            >
              {headOpen ? <ChevronUpIcon size={16} /> : <ChevronDownIcon size={16} />}
            </button>
          </div>
            <nav className="tabs">
              <button className={tab === 'conversation' ? 'tab tab-on' : 'tab'} onClick={() => switchTab('conversation')}>
                <CommentDiscussionIcon size={16} />
                Conversation
                <span className="counter">{timeline ? countComments(timeline) : '…'}</span>
              </button>
              <button className={tab === 'files' ? 'tab tab-on' : 'tab'} onClick={() => switchTab('files')}>
                <FileDiffIcon size={16} />
                Files changed
                <span className="counter">{data.pr.changedFiles}</span>
              </button>
              <button className={tab === 'cycles' ? 'tab tab-on' : 'tab'} onClick={() => switchTab('cycles')}>
                <ChecklistIcon size={16} />
                Review cycles
                <span className="counter">{review.state.cycles.length}</span>
              </button>
              <button className={tab === 'explain' ? 'tab tab-on' : 'tab'} onClick={() => switchTab('explain')}>
                <BookIcon size={16} />
                Explain diff
                {explain.running && <span className="spinner" title="Claude is writing the explanation" />}
                {explain.news === 'ready' && <span className="tab-news tab-news-ready" title="The explanation is ready" aria-label="ready" />}
                {explain.news === 'failed' && <span className="tab-news tab-news-failed" title="The explanation failed" aria-label="failed" />}
              </button>
              <button className={tab === 'console' ? 'tab tab-on' : 'tab'} onClick={() => switchTab('console')}>
                <TerminalIcon size={16} />
                Console
                {review.busy && <span className="spinner" />}
              </button>
              <span className="tabs-stat">
                <span className="add">+{data.pr.additions}</span> <span className="del">-{data.pr.deletions}</span>
              </span>
            </nav>

          <div hidden={tab !== 'conversation'}>
            <Conversation data={data} items={timeline} error={timelineError} />
          </div>

          {tab === 'cycles' && (
            <CyclesTab
              review={review}
              pr={prKey}
              onReply={(text) => {
                setChatDraft(text)
                switchTab('console')
              }}
            />
          )}

          {tab === 'explain' && <ExplainTab data={data} explain={explain} worktreePath={review.worktreePath} focus={explainFocus} onToggleFocus={toggleExplainFocus} />}

          {tab === 'console' && (
            <ConsoleTab
              review={review}
              pr={prKey}
              draft={chatDraft}
              onDraft={setChatDraft}
              onBack={() => switchTab(beforeConsole.current)}
              focus={consoleFocus}
              onToggleFocus={toggleExplainFocus}
            />
          )}

          <div className={`layout${sideHidden ? ' layout-wide' : ''}`} hidden={tab !== 'files'}>
            {sidebarCollapsed && (!focus || filesFocus) && (
              <button className="sidebar-expand" onClick={toggleSidebar} title={`Show sidebar${keyHint('sidebar')}`} aria-label="Show sidebar">
                <SidebarCollapseIcon size={16} />
              </button>
            )}
            {sidebarCollapsed && filesMode === 'files' && (
              <button className="sidebar-expand sidebar-expand-second" onClick={toggleFocus} title={filesFocusTitle} aria-label={filesFocus ? 'Leave full screen' : 'Full screen'} aria-pressed={filesFocus}>
                {filesFocus ? <ScreenNormalIcon size={16} /> : <ScreenFullIcon size={16} />}
              </button>
            )}
            <div className="sidebar" hidden={sideHidden}>
              <div className="sidebar-top">
                <div className="mode-switch">
                  <button className={filesMode === 'files' ? 'mode-on' : ''} onClick={() => setFilesMode('files')}>
                    Files
                  </button>
                  <button className={filesMode === 'review' ? 'mode-on' : ''} onClick={enterReview}>
                    Review
                  </button>
                </div>
                {filesMode === 'files' && (
                  <button className="icon-button" onClick={toggleFocus} title={filesFocusTitle} aria-label={filesFocus ? 'Leave full screen' : 'Full screen'} aria-pressed={filesFocus}>
                    {filesFocus ? <ScreenNormalIcon size={16} /> : <ScreenFullIcon size={16} />}
                  </button>
                )}
                <button className="icon-button" onClick={toggleSidebar} title={`Hide sidebar${keyHint('sidebar')}`} aria-label="Hide sidebar">
                  <SidebarExpandIcon size={16} />
                </button>
              </div>
              {filesMode === 'files' ? (
                <FileTree files={data.files} progress={progress} onSelect={selectFile} />
              ) : (
                <ReviewSidebar
                  review={review}
                  branch={data.pr.headRef}
                  prRef={formatPrRef(data.ref)}
                  project={hub ? (hubProject?.ticket ?? null) : hubFailure ? null : undefined}
                  progressOf={sectionProgressOf}
                  onGenerate={() =>
                    sections ? setAskingReason(true) : startOrdering(`First order of cycle ${(review.cycle?.number ?? review.state.cycles.length + 1)}`)
                  }
                  expectedOrderMs={expectedOrderMs}
                  hasOrderHistory={orderDurations.length > 0}
                  lastOrderMs={lastOrderMs}
                  orderCheckNote={orderCheckNote}
                  overshotRepairId={overshotRepairId}
                  typeIndex={typeIndexState}
                  onSend={() => review.sendReview()}
                />
              )}
            </div>
            <main>
              {data.files.length < data.pr.changedFiles && (
                <div className="banner">
                  GitHub returned {data.files.length} of {data.pr.changedFiles} files (API limit).
                </div>
              )}
              {skipFiles.length > 0 && (
                <SkipBanner
                  files={skipFiles}
                  onApply={applySkip}
                  onDismiss={() => {
                    rememberSkipDismissed(skipPending.pr)
                    setSkipHidden(skipDismissed())
                  }}
                />
              )}
              {orderIsStale && adoptTriedFor === staleOrderKey && data && openCycleNow && (
                <div className="banner banner-error">
                  New commits landed after this review order was made (order at {openCycleNow.headSha.slice(0, 7)}, PR now at {data.pr.headSha.slice(0, 7)}). Steps can show
                  old or empty code.{' '}
                  <ActionButton
                    className="link-button"
                    title="Keeps the steps, their order and your comments. Claude only places the lines the new commits added or changed."
                    onClick={() => review.generateOrder({ typesFirst: settings.typesFirst, reason: 'New commits landed after the order was made: place the new lines', keep: true })}
                  >
                    Place new lines
                  </ActionButton>
                  {' · '}
                  <ActionButton className="link-button" onClick={() => startOrdering('New commits landed after the order was made')}>
                    Reorder everything
                  </ActionButton>
                </div>
              )}
              {filesMode === 'review' && reviewStatus(false)}
              {!focus && !(review.busy && review.run?.kind === 'review') && (openAsks > 0 || !review.cycle?.sections || review.cycle.carried === true) && claudeReplies}
              {filesMode === 'files' && ((review.busy && review.run?.kind === 'review') || review.held) && reviewStatus(true)}
              {filesMode === 'review' && review.loaded && !section && !(review.busy && review.run?.kind === 'review') && !review.lastCycle?.finishedAt && (
                <div className="empty">
                  No review order yet. Pick a Claude session on the left and press “Generate review order”.
                </div>
              )}
              {section && scoped && sections && (
                <SectionView
                  review={review}
                  section={section}
                  ancestors={ancestorsOf(sections, section.id)}
                  position={sectionPosition}
                  stepsDone={stepsDone}
                  count={sections.length}
                  progress={sectionProgressOf(section.id)}
                  onStep={stepSection}
                  onMarkViewed={markSectionViewed}
                  back={backTarget ? { title: backTarget.title, onBack: goBack } : null}
                  fields={fieldsControl}
                  focus={focus}
                  onToggleFocus={toggleFocus}
                >
                  {data.files.map((file, index) => {
                    const diff = scoped.get(file.path)
                    return diff ? renderFile(file, index, diff, parsed.get(file.path)?.lines) : null
                  })}
                  {[...scoped]
                    .filter(([path]) => !data.files.some((file) => file.path === path))
                    .map(([path, diff], extra) =>
                      renderFile({ path, previousPath: null, status: 'unchanged', additions: 0, deletions: 0, patch: null }, data.files.length + extra, diff, []),
                    )}
                  {[...(stepFiles ?? [])].some(([, built]) => built.waitsForSource) && <div className="muted step-reading">Reading the rest of the function…</div>}
                </SectionView>
              )}
              {filesMode === 'files' &&
                (shouldLazyLoad(data.files.length)
                  ? data.files.map((file, index) => {
                      const diff = parsed.get(file.path)!
                      const collapsed = collapseOverrides[file.path] ?? viewedOf(viewed, file.path).size >= diff.lines.length
                      return (
                        <LazyFile key={file.path} index={index} path={file.path} height={estimateFileHeight(diff.lines.length, collapsed)}>
                          {() => renderFile(file, index, diff)}
                        </LazyFile>
                      )
                    })
                  : data.files.map((file, index) => renderFile(file, index, parsed.get(file.path)!)))}
            </main>
          </div>
        </div>
      )}

      {drillMenu && (
        <div className="menu-backdrop" onClick={() => setDrillMenu(null)}>
          <div
            className="menu"
            style={{ left: Math.min(drillMenu.x, window.innerWidth - 660), top: Math.min(drillMenu.y, window.innerHeight * 0.5 - 16) }}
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

      {askingReason && <ReasonDialog onConfirm={startOrdering} onCancel={() => setAskingReason(false)} />}

      {settingsOpen && (
        <SettingsDialog
          settings={settings}
          onToggle={toggleSetting}
          onClickKey={setClickKey}
          onClose={() => setSettingsOpen(false)}
          onSkipChanged={reloadCurrent}
        />
      )}

      <Drawer current={data ? { pr: { repo: hubRepo, number: data.ref.number } } : {}} />
      <FindBar />

      {toast && (
        <div className="toast" key={toast.id}>
          {toast.message}
          {undoStack.current.length > 0 && <button onClick={undo}>Undo</button>}
        </div>
      )}
    </div>
    </CarryProvider>
    </QueueProvider>
    </CollapseProvider>
  )
}

const MergeStopped = ({ note, stopped, onRetry }: { note: string; stopped: boolean; onRetry: (hint: string) => Promise<void> }) => {
  const [hint, setHint] = useState('')
  const [open, setOpen] = useState(false)
  const [sending, setSending] = useState(false)
  const retry = () => {
    setSending(true)
    return onRetry(hint).finally(() => {
      setSending(false)
      setOpen(false)
      setHint('')
    })
  }
  return (
    <section className="merge-stopped" aria-label={stopped ? 'Merge stopped' : 'The merge waits for you'}>
      <div className="merge-stopped-head">
        <b>{stopped ? 'Merge stopped' : 'The merge waits for you'}</b>
        <span className="file-spacer" />
        {!open && (
          <>
            <button className="btn" onClick={() => setOpen(true)}>
              Tell Claude how
            </button>
            <ActionButton className="btn btn-primary" disabled={sending} onClick={retry} title="Claude tries again from the start: merges the base in, resolves the conflicts, gets the checks green, then it merges">
              {sending ? 'Starting…' : 'Try again'}
            </ActionButton>
          </>
        )}
      </div>
      <p className="merge-stopped-note">{note}</p>
      {open && (
        <div className="merge-stopped-form">
          <textarea autoFocus rows={2} value={hint} onChange={(event) => setHint(event.target.value)} placeholder="For example: resolve the conflicts, keep master’s version of the generated files, then merge." aria-label="Your note for Claude" />
          <div className="merge-stopped-actions">
            <ActionButton className="btn btn-primary" disabled={sending} onClick={retry}>
              {sending ? 'Starting…' : 'Try again with this'}
            </ActionButton>
            <button className="btn" onClick={() => setOpen(false)}>
              Cancel
            </button>
          </div>
        </div>
      )}
    </section>
  )
}

const hoveredChangedRow = () => document.querySelector<HTMLElement>('.diff-row.diff-add:hover, .diff-row.diff-del:hover')

const useLineKeys = (active: boolean) => {
  useEffect(() => {
    if (!active) return
    const onKey = (event: KeyboardEvent) => {
      const selector = keyPressed('commentLine', event) ? '.add-comment:not(.ask-button)' : keyPressed('askLine', event) ? '.add-comment.ask-button' : null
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

const ConversationsToggle = ({ count, active }: { count: number; active: boolean }) => {
  const { all, setAll } = useCollapse()
  const hidden = all === true
  useEffect(() => {
    if (!active) return
    const onKey = (event: KeyboardEvent) => {
      if (!keyPressed('toggleConversations', event)) return
      if (document.querySelector('.menu-backdrop, .dialog-backdrop')) return
      if (keyPressed('commentLine', event) && hoveredChangedRow()?.querySelector('.add-comment:not(.ask-button)')) return
      event.preventDefault()
      setAll(!hidden)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [active, hidden, setAll])
  return (
    <button
      className={`btn conversations-toggle${hidden ? ' claude-toggle-on' : ''}`}
      onClick={() => setAll(!hidden)}
      disabled={count === 0}
      title={hidden ? 'Show all conversations (c)' : 'Collapse all conversations to one line (c)'}
    >
      <CommentIcon size={16} />
      {hidden ? 'Show' : 'Hide'} {count}
    </button>
  )
}
