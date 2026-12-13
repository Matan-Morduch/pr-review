import { plainTool } from '../lib/plainRun'
import { useEffect, useMemo, useState } from 'react'
import { type ClaudeRun, stopWork, type WorkView } from '../api'
import { ActionButton } from '../components/ActionButton'
import { STATUS_SHORT } from '../hub/hub'
import { appLinkOfPr } from '../hub/openPrs'
import { useHub } from '../hub/useHub'
import { formatDuration, useElapsed } from '../lib/duration'
import { timeAgo } from '../lib/time'
import { MAX_GOAL_RUNS } from './buildGoal'
import { type BuildPr, type BuildRow, buildRows, buildSummary, mergeMarks, type RowState, sliceMarks, startedMarks, unfinished, waitsFor } from './buildProgress'
import { buildBlock } from './buildGate'
import type { Slice, StepName } from './work'
import { SessionList } from './SessionList'
import { sliceSessionStates } from './sessions'

const ROW_LABEL: Record<RowState, string> = {
  waiting: 'waiting',
  building: 'building now',
  stopped: 'stopped part-way',
  opening: 'opening a session',
  session: 'building in a session',
  failed: 'session did not start',
  pr: 'PR open, still working',
  review: 'ready for your review',
  done: 'done',
  merged: 'merged',
  blocked: 'blocked',
}

export const useBuildPrs = (ticket: string | null): BuildPr[] => {
  const { hub } = useHub()
  return useMemo(() => {
    if (!ticket || !hub) return []
    const seen = new Map<number, BuildPr>()
    for (const project of hub.projects)
      for (const pr of project.prs)
        if ((pr.tickets.includes(ticket) || project.ticket === ticket) && !seen.has(pr.number))
          seen.set(pr.number, { number: pr.number, title: pr.title, url: pr.url, headRef: pr.headRef, draft: pr.draft, state: pr.state, status: STATUS_SHORT[pr.status] })
    return [...seen.values()]
  }, [hub, ticket])
}

export const useBuildRows = (item: WorkView, order: readonly Slice[], run: ClaudeRun | null): { rows: BuildRow[]; building: boolean } => {
  const prs = useBuildPrs(item.ticket)
  const building = item.running && item.step?.name === 'launch'
  const live = run && (run.kind === 'work:launch' || run.kind === 'work:ask') ? sliceMarks(run.events.filter((event) => event.t === 'text').map((event) => event.text)) : {}
  const marks = mergeMarks(mergeMarks(startedMarks(item.launch?.started ?? []), item.buildMarks ?? {}), live)
  const sessions = sliceSessionStates(order.map((slice) => slice.id), item.sessions ?? [], item.sessionsOpening ?? [], item.ticket, [])
  return { rows: buildRows(order, marks, prs, building, sessions), building }
}

const PrLink = ({ pr }: { pr: BuildPr }) => (
  <a className="hub-code" href={appLinkOfPr(pr.url) ?? pr.url} title="Open this pull request in the app">
    #{pr.number}
  </a>
)

const rowLabel = (rows: readonly BuildRow[], index: number, stacked: boolean): string => {
  const row = rows[index]
  if (row.state !== 'waiting') return ROW_LABEL[row.state]
  const after = waitsFor(rows, index, stacked)
  return after ? `not started · after ${after}` : 'not started'
}

const StatusLine = ({ item, rows, building, run, step, onReview }: { item: WorkView; rows: BuildRow[]; building: boolean; run: ClaudeRun | null; step: (body: { step: StepName } & Record<string, unknown>) => unknown; onReview?: () => unknown }) => {
  const [continuing, setContinuing] = useState(false)
  useEffect(() => {
    if (!continuing) return
    if (item.running) {
      setContinuing(false)
      return
    }
    const timer = window.setTimeout(() => setContinuing(false), 20_000)
    return () => window.clearTimeout(timer)
  }, [continuing, item.running])
  const goal = item.launch?.goal
  const launchRun = run?.kind === 'work:launch' ? run : null
  const elapsed = useElapsed(building ? (launchRun?.startedAt ?? item.step?.startedAt ?? null) : null)
  if (building) {
    const tool = launchRun?.events.filter((event) => event.t === 'tool').at(-1)?.text
    return (
      <div className="wk-running">
        <span className="spinner" /> Claude is building · {formatDuration(elapsed)}
        {goal?.active ? ` · run ${goal.runs}` : ''}
        {tool ? <span className="muted"> · {plainTool(tool)}</span> : null}
        {goal?.active && <div className="muted">Goal: every slice built. If a run ends early, the app starts Claude again (up to {MAX_GOAL_RUNS} runs). It stops when Claude needs you, after two runs in a row without progress, or when you press Stop.</div>}
      </div>
    )
  }
  if (goal?.active && goal.waiting)
    return (
      <>
        <div className="wk-build-stopped">
          <span className="muted">Claude is waiting for the sessions building {goal.waiting.join(', ')} on other machines. It starts again when one of them opens its draft PR.</span>
          <ActionButton className="btn" onClick={() => stopWork(item.id, false)}>
            Stop waiting
          </ActionButton>
        </div>
        <SessionList item={item} />
      </>
    )
  if (goal?.active) return <div className="muted">The run ended early. Starting the next run…</div>
  const left = unfinished(rows)
  if (left.length === 0)
    return (
      <div className="wk-build-stopped">
        <span className="muted">Every slice is done.</span>
        {onReview && item.stage === 'build' && (
          <ActionButton className="btn btn-primary" onClick={() => onReview()}>
            Review the stack
          </ActionButton>
        )}
      </div>
    )
  const launch = item.launch
  const ended = item.step?.name === 'launch' && item.step.finishedAt ? ` ${timeAgo(item.step.finishedAt)}` : ''
  if (!launch || launch.mode === 'herdr') return <SessionList item={item} />
  return (
    <div className="wk-build-stopped">
      <span>
        {goal?.stopped ? <b>{goal.stopped} </b> : null}
        The build run ended{ended} with {left.length} of {rows.length} slices not done. Nothing is building now. Work an agent left unfinished stays in the worktree.
      </span>
      <ActionButton
        className="btn btn-primary"
        disabled={continuing || item.running || buildBlock(item) !== null}
        title={buildBlock(item) ?? undefined}
        onClick={() => {
          setContinuing(true)
          return step({ step: 'launch', mode: launch.mode, parallel: launch.parallel, spread: launch.spread === true, slices: left })
        }}
      >
        {continuing ? 'Starting…' : `Continue the build: ${left.join(' → ')}`}
      </ActionButton>
    </div>
  )
}

export const BuildPanel = ({ item, rows, building, run, step, onReview }: { item: WorkView; rows: BuildRow[]; building: boolean; run: ClaudeRun | null; step: (body: { step: StepName } & Record<string, unknown>) => unknown; onReview?: () => unknown }) => {
  const stacked = item.launch?.mode !== 'herdr' && item.launch?.mode !== 'subagents'
  return (
    <section className="wk-panel wk-build">
      <div className="wk-build-head">
        <h2>Build</h2>
        <span className="muted">{buildSummary(rows)}</span>
      </div>
      <StatusLine item={item} rows={rows} building={building} run={run} step={step} onReview={onReview} />
      <ol className="wk-build-rows">
        {rows.map((row, index) => (
          <li key={row.slice.id} className={`wk-build-row wk-build-${row.state}`}>
            <span className="hub-code">{row.slice.id}</span>
            <span className="wk-build-title" title={row.slice.summary}>{row.slice.title}</span>
            <span className={`wk-build-chip wk-build-chip-${row.state}`}>{rowLabel(rows, index, stacked)}</span>
            {row.pr ? (
              <span className="muted">
                <PrLink pr={row.pr} /> {row.pr.draft ? 'draft' : 'open'} · {row.pr.status}
              </span>
            ) : (
              <span />
            )}
            {row.note && <div className="muted wk-build-note">{row.note}</div>}
          </li>
        ))}
      </ol>
    </section>
  )
}
