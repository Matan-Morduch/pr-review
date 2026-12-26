import { keepRowInView } from '../lib/keepInView'
import { CheckIcon, ChevronDownIcon, CommentIcon, ChevronRightIcon, CopyIcon, FoldDownIcon, FoldIcon, FoldUpIcon, UnfoldIcon } from '@primer/octicons-react'
import { keyHint } from '../lib/settings'
import { Fragment, memo, type MouseEvent, useEffect, useMemo, useRef, useState } from 'react'
import type { PrFile } from '../api'
import { hasWideNumbers, stepStat } from '../factory/prWords'
import type { DiffLine, ParsedDiff } from '../lib/diff'
import { boundsOf, EXPAND_STEP, extraAbove, extraBelow, type ExtraLine, roomAbove, roomBelow } from '../lib/expand'
import { escapeHtml } from '../lib/highlight'
import { hiddenContextOf, rememberHiddenContext } from '../lib/hiddenContext'
import { buildRows, contextToFold, unmarkableRunOf } from '../lib/rows'
import { InlineResizeHandle } from './InlineWidth'
import { isSourceKey, linkSymbols } from '../review/sections'
import { keepLinksOf, linkFieldAccess } from '../review/typeIndex'
import { fileKeys, progressOf } from '../lib/viewed'
import { collapsesByDefault, type CommentThread, previewOf, STATUS_LABEL, STATUS_TONE } from '../review/threads'
import type { QuestionThread } from '../review/types'
import { useCollapse } from './Collapse'
import { draftId, openDraft, useOpenDrafts } from '../lib/drafts'
import { Composer } from './Composer'
import { CommentThreadCard, ExplainBox, QuestionThreadCard } from './Comments'
import { ActionButton } from './ActionButton'
import { type SourceRef, useFileSource } from './useFileSource'
import { useHighlighted } from './useHighlighted'
import { repoLinkResolver } from '../lib/repoLinks'
import { MarkdownDoc } from './Markdown'
import { isMarkdownPath, newTextOf, setMarkdownView, useMarkdownView } from '../lib/markdownView'
import { copyText } from '../lib/copyText'

export type DragMode = 'view' | 'unview'

export interface DragRange {
  from: number
  to: number
  mode: DragMode
}

interface Props {
  index: number
  file: PrFile
  parsed: ParsedDiff
  viewed: ReadonlySet<string>
  drag: DragRange | null
  collapsedOverride: boolean | undefined
  onToggleCollapse: (path: string, collapsed: boolean) => void
  onDragStart: (path: string, idx: number, mode: DragMode) => void
  onMark: (path: string, keys: string[], isViewed: boolean) => void
  sourceLines?: DiffLine[]
  again?: ReadonlySet<string>
  sourceHtml?: ReadonlyMap<number, string>
  source?: SourceRef
  explain?: ExplainControl
  drill?: DrillControl
  flash?: Flash
  threads?: QuestionThread[]
  askingId?: number | null
  startingAskId?: number | null
  askFailure?: { draft: string; text: string } | null
  startingNote?: string | null
  onAsk?: (path: string, line: DiffLine, text: string, draft: string) => unknown
  onFollowUp?: (id: number, text: string) => unknown
  onDeleteThread?: (id: number) => void
  commentThreads?: CommentThread[]
  cycleCount?: number
  replyingId?: number | null
  onAskNow?: (id: number, text: string) => unknown
  onQueue?: (id: number, text: string) => void
  onComment?: (path: string, line: DiffLine, text: string) => void
  onEditComment?: (id: number, text: string) => void
  onDeleteComment?: (id: number) => void
  repoFiles?: RepoFiles
}

export interface RepoFiles {
  paths: ReadonlySet<string>
  open: (path: string) => void
}

export interface DrillClick {
  name: string
  at: { x: number; y: number }
  qualifier: string | undefined
  path: string
  line: DiffLine | null
  column: number | null
}

export interface DrillControl {
  pattern: RegExp
  patternFor: (path: string) => RegExp
  fields: ReadonlySet<string>
  namesAt: (path: string, newNo: number | null, text: string) => ReadonlySet<string> | null
  outsideAt: (path: string, newNo: number | null) => ReadonlySet<string> | null
  noteAt: (path: string, newNo: number | null) => string | undefined
  wants: (event: { metaKey: boolean; ctrlKey: boolean; altKey: boolean; shiftKey: boolean }) => 'declaration' | 'uses' | null
  onDrill: (click: DrillClick) => void
  onUses: (click: DrillClick) => void
}

export interface Flash {
  key: string
  nonce: number
}

export interface ExplainControl {
  id: string
  text: string | null
  busy: boolean
  disabled: boolean
  onExplain: () => unknown
  onCancel: () => unknown
}

const NO_COMMENTS: CommentThread[] = []
const ignore = () => undefined
const NO_THREADS: QuestionThread[] = []
const NOT_AGAIN: ReadonlySet<string> = new Set()

const SIGN = { add: '+', del: '-', ctx: ' ' } as const
const STAT_BLOCKS = 5
const NEAR_VIEWPORT = '1200px'
const SMALL_GAP = 6

const plural = (count: number) => (count === 0 ? 'viewed context' : `${count} viewed line${count === 1 ? '' : 's'}`)

const statBlocks = (additions: number, deletions: number) => {
  const total = additions + deletions
  if (total === 0) return { add: 0, del: 0 }
  const scale = total > STAT_BLOCKS ? STAT_BLOCKS / total : 1
  const add = Math.round(additions * scale)
  return { add, del: Math.min(STAT_BLOCKS - add, Math.max(deletions > 0 ? 1 : 0, Math.round(deletions * scale))) }
}

const useNearViewport = () => {
  const ref = useRef<HTMLElement>(null)
  const [near, setNear] = useState(false)
  useEffect(() => {
    const element = ref.current
    if (!element || near) return
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) setNear(true)
      },
      { rootMargin: NEAR_VIEWPORT },
    )
    observer.observe(element)
    return () => observer.disconnect()
  }, [near])
  return { ref, near }
}

export const DiffStat = ({ additions, deletions }: { additions: number; deletions: number }) => {
  const { add, del } = statBlocks(additions, deletions)
  return (
    <span className="diffstat" aria-hidden>
      {Array.from({ length: STAT_BLOCKS }, (_, block) => (
        <span key={block} className={block < add ? 'block-add' : block < add + del ? 'block-del' : ''} />
      ))}
    </span>
  )
}

export const CodeLine = ({ line, html, note }: { line: DiffLine; html: string | undefined; note?: string }) => (
  <code className="code" data-note={note}>
    <span className="sign">{SIGN[line.kind]}</span>
    <span className="code-inner" dangerouslySetInnerHTML={{ __html: html ?? escapeHtml(line.text) }} />
  </code>
)

export const FileDiff = memo(function FileDiff({
  index,
  file,
  parsed,
  viewed,
  drag,
  collapsedOverride,
  onToggleCollapse,
  onDragStart,
  onMark,
  sourceLines,
  again = NOT_AGAIN,
  sourceHtml,
  source,
  explain,
  drill,
  flash,
  threads = NO_THREADS,
  askingId = null,
  startingAskId = null,
  askFailure = null,
  startingNote = null,
  onAsk,
  onFollowUp,
  onDeleteThread,
  commentThreads = NO_COMMENTS,
  cycleCount = 0,
  replyingId = null,
  onAskNow,
  onQueue,
  onComment,
  onEditComment,
  onDeleteComment,
  repoFiles,
}: Props) {
  const openDrafts = useOpenDrafts()
  const commentDraft = (lineKey: string) => draftId('line', file.path, lineKey, 'comment')
  const askDraft = (lineKey: string) => draftId('line', file.path, lineKey, 'ask')
  const [expandedHunks, setExpandedHunks] = useState<ReadonlySet<number>>(new Set())
  const [copied, setCopied] = useState(false)
  const markdownView = useMarkdownView()
  const readable = isMarkdownPath(file.path) && file.status !== 'removed'
  const reading = readable && markdownView === 'read'
  const resolveHref = useMemo(
    () => (source && reading ? repoLinkResolver({ ref: source.ref, sha: source.sha, filePath: file.path, changedPaths: repoFiles?.paths ?? new Set() }) : undefined),
    [source, reading, file.path, repoFiles],
  )
  const openRepoFile = (event: MouseEvent) => {
    const path = (event.target as Element).closest('a[data-repo-file]')?.getAttribute('data-repo-file')
    if (!path || !repoFiles || event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return
    event.preventDefault()
    repoFiles.open(path)
  }
  const { ref, near } = useNearViewport()
  const toView = useMemo(() => (again.size === 0 ? parsed.lines : parsed.lines.filter((line) => !again.has(line.key))), [parsed, again])
  const viewedToView = useMemo(
    () => (again.size === 0 ? viewed : new Set([...viewed].filter((key) => !again.has(key)))),
    [viewed, again],
  )
  const [hiddenContext, setHiddenContext] = useState(() => hiddenContextOf(file.path))
  const changeHiddenContext = (change: (keys: Set<string>) => void) =>
    setHiddenContext((current) => {
      const next = new Set(current)
      change(next)
      rememberHiddenContext(file.path, next)
      return next
    })
  const folding = useMemo(() => {
    const context = contextToFold(parsed.hunks, viewedToView, again, hiddenContext)
    return context.size === 0 ? viewedToView : new Set([...viewedToView, ...context])
  }, [parsed, viewedToView, again, hiddenContext])
  const rows = useMemo(() => buildRows(parsed.hunks, folding, expandedHunks), [parsed, folding, expandedHunks])
  const stat = sourceLines ? stepStat(toView) : { additions: file.additions, deletions: file.deletions }
  const onlyAgain = again.size > 0 && toView.length === 0
  const { total, done } = onlyAgain ? { total: 0, done: 0 } : progressOf(toView, viewed)
  const allViewed = done === total
  const collapsed = collapsedOverride ?? (allViewed && !onlyAgain)
  const plainHighlighted = useHighlighted(sourceLines ?? parsed.lines, file.path, near && !collapsed)
  const highlighted = useMemo(() => {
    if (!plainHighlighted || !drill) return plainHighlighted
    const byIdx = new Map((sourceLines ?? parsed.lines).map((line) => [line.idx, line]))
    return new Map(
      [...plainHighlighted].map(([idx, html]) => {
        const line = byIdx.get(idx)
        const names = line ? drill.namesAt(file.path, line.kind === 'del' ? null : line.newNo, line.text) : null
        const outside = line ? drill.outsideAt(file.path, line.kind === 'del' ? null : line.newNo) : null
        return [idx, keepLinksOf(linkFieldAccess(linkSymbols(html, drill.patternFor(file.path)), drill.fields), names, outside)]
      }),
    )
  }, [plainHighlighted, drill, sourceLines, parsed, file.path])
  const linkedSource = useMemo(() => {
    if (!sourceHtml || !drill) return sourceHtml
    const textOf = new Map((sourceLines ?? []).map((line) => [line.newNo, line.text]))
    return new Map(
      [...sourceHtml].map(([newNo, html]) => [
        newNo,
        keepLinksOf(linkFieldAccess(linkSymbols(html, drill.patternFor(file.path)), drill.fields), drill.namesAt(file.path, newNo, textOf.get(newNo) ?? ''), drill.outsideAt(file.path, newNo)),
      ]),
    )
  }, [sourceHtml, drill, sourceLines, file.path])
  const htmlOf = (line: DiffLine) => (isSourceKey(line.key) && line.newNo !== null ? linkedSource?.get(line.newNo) : highlighted?.get(line.idx))

  const knownKeys = useMemo(() => new Set((sourceLines ?? parsed.lines).map((line) => line.key)), [sourceLines, parsed])
  const isStepView = sourceLines !== undefined
  const orphans = isStepView ? [] : commentThreads.filter((thread) => thread.lineKey !== null && !knownKeys.has(thread.lineKey))
  const threadCard = (thread: CommentThread, orphan = false) => (
    <CommentThreadCard
      key={thread.id}
      thread={thread}
      collapsedByDefault={collapsesByDefault(thread, cycleCount) || (orphan && thread.status !== 'pending')}
      busy={replyingId === thread.id}
      onAskNow={onAskNow ?? ignore}
      onQueue={onQueue ?? ignore}
      onEdit={onEditComment ?? ignore}
      onDelete={onDeleteComment ?? ignore}
    />
  )

  const folds = useCollapse()
  const flashedLine = flash ? parsed.lines.find((line) => line.key === flash.key) : undefined
  const flashDone = useRef(0)
  const stopKeeping = useRef<(() => void) | null>(null)
  useEffect(() => {
    if (!flash || !flashedLine || flashDone.current === flash.nonce) return
    if (collapsed) return onToggleCollapse(file.path, false)
    const hunkIdx = parsed.hunks.findIndex((hunk) => hunk.lines.includes(flashedLine))
    const row = ref.current?.querySelector<HTMLElement>(`.diff-row[data-idx="${flashedLine.idx}"]`)
    if (!row) {
      if (hunkIdx >= 0 && !expandedHunks.has(hunkIdx)) setExpandedHunks((current) => new Set(current).add(hunkIdx))
      return
    }
    flashDone.current = flash.nonce
    row.scrollIntoView({ block: 'center' })
    stopKeeping.current?.()
    stopKeeping.current = keepRowInView(row)
  }, [flash, flashedLine, collapsed, expandedHunks, parsed, file.path, onToggleCollapse, ref])
  useEffect(() => () => stopKeeping.current?.(), [])

  const [extra, setExtra] = useState<Record<number, { above: number; below: number }>>({})
  const [gapChoice, setGapChoice] = useState<Record<number, boolean>>({})
  useEffect(() => {
    setExtra({})
    setGapChoice({})
  }, [parsed])
  const isGapShown = (hunkIdx: number, size: number) => gapChoice[hunkIdx] ?? size <= SMALL_GAP
  const toggleGap = (hunkIdx: number, size: number) =>
    setGapChoice((current) => ({ ...current, [hunkIdx]: !(current[hunkIdx] ?? size <= SMALL_GAP) }))
  const collapse = (hunkIdx: number, side: 'above' | 'below') =>
    setExtra((current) => ({ ...current, [hunkIdx]: { ...(current[hunkIdx] ?? { above: 0, below: 0 }), [side]: 0 } }))
  const wantsSource = Object.values(extra).some((counts) => counts.above > 0 || counts.below > 0) || (reading && file.status !== 'added')
  const { source: fileSource, error: sourceError } = useFileSource(source, file.path, wantsSource)
  const bounds = useMemo(() => parsed.hunks.map(boundsOf), [parsed])
  const canExpand = source !== undefined && file.status !== 'removed'
  const extraOf = (hunkIdx: number) => extra[hunkIdx] ?? { above: 0, below: 0 }
  const floorOf = (hunkIdx: number) =>
    hunkIdx === 0 ? 0 : (bounds[hunkIdx - 1].newEnd ?? 0) + extraOf(hunkIdx - 1).below
  const ceilingOf = (hunkIdx: number) => {
    const fileEnd = fileSource ? fileSource.lines.length + 1 : Number.MAX_SAFE_INTEGER
    const next = bounds[hunkIdx + 1]?.newStart
    return Math.min(fileEnd, next === null || next === undefined ? fileEnd : next - extraOf(hunkIdx + 1).above)
  }
  const expand = (hunkIdx: number, side: 'above' | 'below') =>
    setExtra((current) => {
      const counts = current[hunkIdx] ?? { above: 0, below: 0 }
      return { ...current, [hunkIdx]: { ...counts, [side]: counts[side] + EXPAND_STEP } }
    })
  const extraRow = (line: ExtraLine) => (
    <div className="diff-row diff-extra" key={`x${line.newNo}`}>
      <div className="gutter gutter-static">
        <span className="num">{line.oldNo ?? ''}</span>
        <span className="num">{line.newNo}</span>
      </div>
      <code className="code">
        <span className="sign"> </span>
        <span
          className="code-inner"
          dangerouslySetInnerHTML={{ __html: fileSource?.html.get(line.newNo) ?? escapeHtml(line.text) }}
        />
      </code>
    </div>
  )

  const toggleHunk = (hunkIdx: number, expanded: boolean) => {
    const hunkKeys = parsed.hunks[hunkIdx]?.lines.map((line) => line.key) ?? []
    if (expanded && hunkKeys.some((key) => hiddenContext.has(key))) changeHiddenContext((keys) => hunkKeys.forEach((key) => keys.delete(key)))
    setExpandedHunks((current) => {
      const next = new Set(current)
      if (expanded) next.add(hunkIdx)
      else next.delete(hunkIdx)
      return next
    })
  }
  const hideContext = (hunkIdx: number, key: string) => {
    changeHiddenContext((keys) => unmarkableRunOf(parsed.hunks, again, key).forEach((member) => keys.add(member)))
    if (expandedHunks.has(hunkIdx)) toggleHunk(hunkIdx, false)
  }

  const copyPath = () => {
    void copyText(file.path).then(() => {
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1500)
    })
  }

  const toggleFromHeader = (event: MouseEvent<HTMLElement>) => {
    const onControl = event.target instanceof Element && event.target.closest('button, label, input, a') !== null
    const selection = window.getSelection()
    const draggedHere = selection !== null && !selection.isCollapsed && event.currentTarget.contains(selection.anchorNode)
    if (onControl || draggedHere) return
    onToggleCollapse(file.path, !collapsed)
  }
  const keepRepeatClicksFromSelecting = (event: MouseEvent<HTMLElement>) => {
    if (event.detail > 1) event.preventDefault()
  }

  return (
    <section
      ref={ref}
      className={`file${allViewed ? ' file-done' : ''}${collapsed ? ' file-collapsed' : ''}${hasWideNumbers(sourceLines ?? parsed.lines) ? ' file-wide-numbers' : ''}`}
      id={`file-${index}`}
      data-path={file.path}
    >
      <header className="file-header" onClick={toggleFromHeader} onMouseDown={keepRepeatClicksFromSelecting}>
        <button
          className="icon-button"
          onClick={() => onToggleCollapse(file.path, !collapsed)}
          aria-label={collapsed ? 'Expand file' : 'Collapse file'}
        >
          {collapsed ? <ChevronRightIcon size={16} /> : <ChevronDownIcon size={16} />}
        </button>
        <span className="file-path-wrap">
          <span className="file-path">
            <bdi>
              {file.previousPath && `${file.previousPath} → `}
              {file.path}
            </bdi>
          </span>
          <span className="file-path-full" role="tooltip">
            {file.previousPath && `${file.previousPath} → `}
            {file.path}
          </span>
        </span>
        <button className="icon-button" onClick={copyPath} aria-label="Copy file path" title="Copy file path">
          {copied ? <CheckIcon size={16} /> : <CopyIcon size={16} />}
        </button>
        <span className="file-spacer" />
        {readable && (
          <span className="md-switch" role="group" aria-label="How to show this markdown file">
            <button className={reading ? 'md-switch-on' : ''} aria-pressed={reading} onClick={() => setMarkdownView('read')} title="Show the file as a formatted document">
              Read
            </button>
            <button className={reading ? '' : 'md-switch-on'} aria-pressed={!reading} onClick={() => setMarkdownView('changes')} title="Show the line-by-line changes">
              Changes
            </button>
          </span>
        )}
        {file.status !== 'modified' && <span className={`status status-${file.status}`}>{file.status}</span>}
        {stat.additions + stat.deletions > 0 && (
          <>
            <span className="stat" title={sourceLines ? `In this step. The whole file: +${file.additions} -${file.deletions}` : undefined}>
              <span className="add">+{stat.additions}</span> <span className="del">-{stat.deletions}</span>
            </span>
            <DiffStat {...stat} />
          </>
        )}
        {explain && (
          <ActionButton
            className="btn explain-button"
            onClick={() => (explain.busy ? explain.onCancel() : explain.onExplain())}
            disabled={explain.disabled && !explain.busy}
            title={explain.busy ? 'Click to stop' : undefined}
          >
            {explain.busy && <span className="spinner" />}
            {explain.busy ? 'Explaining… Stop' : explain.text ? 'Explain again' : 'Explain'}
          </ActionButton>
        )}
        <label className={`viewed-toggle${allViewed ? ' viewed-on' : ''}`}>
          <input
            type="checkbox"
            checked={allViewed}
            disabled={onlyAgain}
            onChange={() => onMark(file.path, fileKeys(toView), !allViewed)}
          />
          Viewed
          {onlyAgain && <span className="viewed-count">nothing new</span>}
          {!allViewed && done > 0 && (
            <span className="viewed-count">
              {done}/{total}
            </span>
          )}
        </label>
      </header>
      {explain?.text && !collapsed && <ExplainBox id={explain.id} text={explain.text} />}
      {!collapsed && orphans.length > 0 && (
        <div className="inline-comments orphan-threads">
          <div className="muted orphan-label">On lines that have changed since the comment</div>
          {orphans.map((thread) => threadCard(thread, true))}
        </div>
      )}
      {!collapsed && reading && (
        <div className="md-doc" onClick={openRepoFile}>
          {file.status === 'added' ? (
            <MarkdownDoc text={newTextOf(parsed.lines)} resolveHref={resolveHref} />
          ) : fileSource ? (
            <MarkdownDoc text={fileSource.lines.join('\n')} resolveHref={resolveHref} />
          ) : sourceError ? (
            <p className="muted">Could not read the whole file: {sourceError}. Press Changes to see only the changed lines.</p>
          ) : (
            <p className="muted">Reading the file…</p>
          )}
        </div>
      )}
      {!collapsed && !reading && parsed.lines.length === 0 && (
        <div className="no-patch">
          {file.additions + file.deletions > 0 && file.patch
            ? 'The lines this step points to are no longer in the diff: the code changed after the steps were made. Press Prepare again…'
            : 'GitHub shows no text for this file: it is not text, only renamed, or too large.'}
        </div>
      )}
      {!collapsed && !reading && parsed.lines.length > 0 && (
        <div
          className="file-body"
          onClick={(event) => {
            const wanted = drill && event.target instanceof Element ? drill.wants(event) : null
            if (!drill || !wanted || !(event.target instanceof Element)) return
            const symbol = event.target.closest<HTMLElement>('[data-sym]')
            const name = symbol?.dataset.sym
            if (!name) return
            event.preventDefault()
            const idx = Number(symbol.closest<HTMLElement>('.diff-row[data-idx]')?.dataset.idx ?? -1)
            const code = symbol.closest<HTMLElement>('.code-inner')
            const before = code ? document.createRange() : null
            if (code && before) {
              before.setStart(code, 0)
              before.setEndBefore(symbol)
            }
            const click: DrillClick = {
              name,
              at: { x: event.clientX, y: event.clientY },
              qualifier: symbol.dataset.q,
              path: file.path,
              line: parsed.lines.find((line) => line.idx === idx) ?? null,
              column: before ? before.toString().length + 1 : null,
            }
            if (wanted === 'uses') drill.onUses(click)
            else drill.onDrill(click)
          }}
        >
          {rows.map((row, position) => {
            if (row.type === 'hunk') {
              const hunk = parsed.hunks[row.hunkIdx]
              const gap = hunk.gapBefore
              const above =
                !gap && fileSource
                  ? extraAbove(bounds[row.hunkIdx], extraOf(row.hunkIdx).above, floorOf(row.hunkIdx), fileSource.lines)
                  : []
              const moreAbove = !gap && canExpand && roomAbove(bounds[row.hunkIdx], floorOf(row.hunkIdx)) > above.length
              const gapShown = gap !== undefined && isGapShown(row.hunkIdx, gap.length)
              const controls = (
                <>
                  {row.expanded && row.viewedCount > 0 && (
                    <button className="link-button" onClick={() => toggleHunk(row.hunkIdx, false)}>
                      Hide {plural(row.viewedChanges)}
                    </button>
                  )}
                  {hunk.lines.some((line) => !again.has(line.key) && !viewed.has(line.key)) && (
                    <button
                      className="link-button hunk-mark"
                      onClick={() =>
                        onMark(
                          file.path,
                          hunk.lines.filter((line) => !again.has(line.key)).map((line) => line.key),
                          true,
                        )
                      }
                    >
                      Mark viewed
                    </button>
                  )}
                </>
              )
              if (gap) {
                return (
                  <Fragment key={`h${row.hunkIdx}`}>
                    {(!gapShown || gap.length > SMALL_GAP) && (
                      <div className="hunk-row">
                        <div className="hunk-gutter">
                          <button
                            className="expand-button"
                            title={gapShown ? 'Hide these lines' : 'Show these lines'}
                            aria-label={gapShown ? 'Hide lines from other steps' : 'Show lines from other steps'}
                            onClick={() => toggleGap(row.hunkIdx, gap.length)}
                          >
                            {gapShown ? <FoldIcon size={16} /> : <UnfoldIcon size={16} />}
                          </button>
                        </div>
                        <span className="hunk-text">
                          {gap.length} line{gap.length === 1 ? '' : 's'} here belong to other steps
                        </span>
                        {controls}
                      </div>
                    )}
                    {gapShown &&
                      gap.map((line, gapPosition) => (
                        <div className={`diff-row diff-${line.kind} diff-foreign`} key={`g${line.idx}`} title="Reviewed in another step">
                          {gapPosition === 0 && gap.length <= SMALL_GAP && (
                            <button
                              className="gap-close"
                              title="Hide these lines (they belong to other steps)"
                              aria-label="Hide lines from other steps"
                              onClick={() => toggleGap(row.hunkIdx, gap.length)}
                            >
                              <FoldIcon size={12} />
                            </button>
                          )}
                          <div className="gutter gutter-static">
                            <span className="num">{line.oldNo ?? ''}</span>
                            <span className="num">{line.newNo ?? ''}</span>
                          </div>
                          <CodeLine line={line} html={highlighted?.get(line.idx)} />
                        </div>
                      ))}
                  </Fragment>
                )
              }
              return (
                <Fragment key={`h${row.hunkIdx}`}>
                  <div className="hunk-row">
                    <div className={`hunk-gutter${moreAbove || above.length > 0 ? '' : ' hunk-gutter-empty'}`}>
                      {above.length > 0 && (
                        <button
                          className="expand-button"
                          title="Hide the code shown above"
                          aria-label="Hide code above"
                          onClick={() => collapse(row.hunkIdx, 'above')}
                        >
                          <FoldIcon size={16} />
                        </button>
                      )}
                      {moreAbove && (
                        <button
                          className="expand-button"
                          title="Show more code above"
                          aria-label="Show more code above"
                          onClick={() => expand(row.hunkIdx, 'above')}
                        >
                          <FoldUpIcon size={16} />
                        </button>
                      )}
                    </div>
                    <span className="hunk-text">{row.header}</span>
                    {controls}
                  </div>
                  {sourceError && extraOf(row.hunkIdx).above > 0 && (
                    <div className="no-patch">Could not load the file: {sourceError}</div>
                  )}
                  {above.map(extraRow)}
                </Fragment>
              )
            }
            if (row.type === 'fold') {
              return (
                <button
                  className="fold-row"
                  key={`f${row.hunkIdx}-${position}`}
                  onClick={() => toggleHunk(row.hunkIdx, true)}
                  title="Show viewed lines"
                >
                  ⋯ {plural(row.count)}
                  {row.header && <span className="fold-header"> · {row.header}</span>}
                </button>
              )
            }
            const { line } = row
            const isAgain = again.has(line.key)
            const selecting = drag !== null && line.idx >= drag.from && line.idx <= drag.to
            const allLineComments = commentThreads.filter((thread) => thread.lineKey === line.key)
            const allLineThreads = threads.filter((thread) => thread.lineKey === line.key)
            const commentFolded = (thread: CommentThread) => folds.isCollapsed(`comment:${thread.id}`, collapsesByDefault(thread, cycleCount))
            const questionFolded = (thread: QuestionThread) => folds.isCollapsed(`question:${thread.id}`, false)
            const lineComments = allLineComments.filter((thread) => !commentFolded(thread))
            const lineThreads = allLineThreads.filter((thread) => !questionFolded(thread))
            const foldedComments = allLineComments.filter(commentFolded)
            const foldedThreads = allLineThreads.filter(questionFolded)
            const next = rows[position + 1]
            const endsHunk = next === undefined || next.hunkIdx !== row.hunkIdx
            const below = endsHunk && fileSource ? extraBelow(bounds[row.hunkIdx], extraOf(row.hunkIdx).below, ceilingOf(row.hunkIdx), fileSource.lines) : []
            const moreBelow = endsHunk && canExpand && !parsed.hunks[row.hunkIdx].joinsNext && roomBelow(bounds[row.hunkIdx], ceilingOf(row.hunkIdx)) > below.length
            return (
              <Fragment key={line.key}>
              <div
                key={flash?.key === line.key ? `flash${flash.nonce}` : undefined}
                className={`diff-row diff-${line.kind}${row.viewed ? ' diff-viewed' : ''}${isAgain ? ' diff-again' : ''}${selecting && !isAgain ? ` selecting-${drag.mode}` : ''}${flash?.key === line.key ? ' diff-flash' : ''}`}
                data-idx={line.idx}
                data-again={isAgain ? '' : undefined}
              >
                {isAgain ? (
                  <div
                    className="gutter gutter-static gutter-context"
                    role="button"
                    title="Seen before or unchanged: nothing to mark here. It folds away once the lines around it are viewed. Click to hide it now."
                    onClick={() => hideContext(row.hunkIdx, line.key)}
                  >
                    <span className="num">{line.oldNo ?? ''}</span>
                    <span className="num">{line.newNo ?? ''}</span>
                  </div>
                ) : (
                  <div
                    className="gutter"
                    role="button"
                    title={row.viewed ? 'Click or drag to mark as not viewed' : 'Click or drag to mark viewed'}
                    onMouseDown={(event) => {
                      if (event.button !== 0) return
                      event.preventDefault()
                      onDragStart(file.path, line.idx, row.viewed ? 'unview' : 'view')
                    }}
                  >
                    <span className="num">{line.oldNo ?? ''}</span>
                    <span className="num">{line.newNo ?? ''}</span>
                  </div>
                )}
                <CodeLine line={line} html={htmlOf(line)} note={line.kind === 'del' ? undefined : drill?.noteAt(file.path, line.newNo)} />
                {(foldedThreads.length > 0 || foldedComments.length > 0) && (
                  <span className="row-threads">
                    {foldedThreads.map((thread) => (
                      <button
                        key={`q${thread.id}`}
                        className="row-thread row-thread-question"
                        title={`Question: ${previewOf(thread.messages[0]?.text ?? '', 300)}\nClick to open`}
                        onClick={() => folds.toggle(`question:${thread.id}`, false)}
                      >
                        <CommentIcon size={12} />
                        {thread.messages.length}
                        <span>Question</span>
                      </button>
                    ))}
                    {foldedComments.map((thread) => (
                      <button
                        key={`c${thread.id}`}
                        className={`row-thread pill-${STATUS_TONE[thread.status]}`}
                        title={`Comment #${thread.id}: ${previewOf(thread.messages[0]?.text ?? '', 300)}\nClick to open`}
                        onClick={() => folds.toggle(`comment:${thread.id}`, collapsesByDefault(thread, cycleCount))}
                      >
                        <CommentIcon size={12} />
                        {thread.messages.length}
                        <span>{STATUS_LABEL[thread.status]}</span>
                      </button>
                    ))}
                  </span>
                )}
                {onComment && (
                  <button
                    className="add-comment"
                    title={`Ask or request a change on this line${keyHint('commentLine', 'askLine')}`}
                    aria-label="Write about this line"
                    onClick={() => openDraft(commentDraft(line.key))}
                  >
                    +
                  </button>
                )}
              </div>
              {(lineComments.length > 0 || lineThreads.length > 0 || openDrafts.has(commentDraft(line.key)) || openDrafts.has(askDraft(line.key))) && (
                <div className="inline-comments">
                  <InlineResizeHandle />
                  {lineThreads.map((thread) => (
                    <QuestionThreadCard
                      key={thread.id}
                      thread={thread}
                      busy={askingId === thread.id || startingAskId === thread.id}
                      starting={startingAskId === thread.id && (startingNote ?? true)}
                      onFollowUp={onFollowUp ?? (() => undefined)}
                      onDelete={onDeleteThread ?? (() => undefined)}
                    />
                  ))}
                  {lineComments.map((thread) => threadCard(thread))}
                  {[askDraft(line.key), commentDraft(line.key)].filter((draft) => openDrafts.has(draft)).map((draft) => (
                    <Composer
                      key={draft}
                      draft={draft}
                      onCancel={() => undefined}
                      problem={askFailure?.draft === draft ? `Not sent: ${askFailure.text}` : undefined}
                      onAsk={onAsk ? (text) => onAsk(file.path, line, text, draft) : undefined}
                      onAdd={(text) => onComment?.(file.path, line, text)}
                    />
                  ))}
                </div>
              )}
              {below.map(extraRow)}
              {(moreBelow || below.length > 0) && (
                <div className="hunk-row expand-row">
                  <div className="hunk-gutter">
                    {moreBelow && (
                      <button className="expand-button" title="Show more code below" aria-label="Show more code below" onClick={() => expand(row.hunkIdx, 'below')}>
                        <FoldDownIcon size={16} />
                      </button>
                    )}
                    {below.length > 0 && (
                      <button className="expand-button" title="Hide the code shown below" aria-label="Hide code below" onClick={() => collapse(row.hunkIdx, 'below')}>
                        <FoldIcon size={16} />
                      </button>
                    )}
                  </div>
                </div>
              )}
              </Fragment>
            )
          })}
        </div>
      )}
    </section>
  )
})
