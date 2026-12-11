import { useMemo } from 'react'
import type { ClaudeRun, WorkView } from '../api'
import { STATUS_SHORT } from '../hub/hub'
import { appLinkOfPr } from '../hub/openPrs'
import { useHub } from '../hub/useHub'
import { formatDuration, useElapsed } from '../lib/duration'
import { timeAgo } from '../lib/time'
import { type BuildPr, type BuildRow, buildRows, buildSummary, mergeMarks, type RowState, sliceMarks } from './buildProgress'
import type { Slice } from './work'

const ROW_LABEL: Record<RowState, string> = {
  waiting: 'waiting',
  building: 'building now',
  stopped: 'started, then Claude stopped',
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
  const marks = mergeMarks(item.buildMarks ?? {}, live)
  return { rows: buildRows(order, marks, prs, building), building }
}

const PrLink = ({ pr }: { pr: BuildPr }) => (
  <a className="hub-code" href={appLinkOfPr(pr.url) ?? pr.url} title="Open this pull request in the app">
    #{pr.number}
  </a>
)

export const BuildPanel = ({ item, rows, building, run }: { item: WorkView; rows: BuildRow[]; building: boolean; run: ClaudeRun | null }) => {
  const launchRun = run?.kind === 'work:launch' ? run : null
  const elapsed = useElapsed(building ? (launchRun?.startedAt ?? item.step?.startedAt ?? null) : null)
  const tool = launchRun?.events.filter((event) => event.t === 'tool').at(-1)?.text
  const finished = item.step?.name === 'launch' && item.step.finishedAt ? item.step.finishedAt : null
  return (
    <section className="wk-panel wk-build">
      <div className="wk-build-head">
        <h2>Build</h2>
        <span className="muted">{buildSummary(rows)}</span>
      </div>
      {building ? (
        <div className="wk-running">
          <span className="spinner" /> Claude is building · {formatDuration(elapsed)}
          {tool ? <span className="muted"> · {tool.slice(0, 160)}</span> : null}
        </div>
      ) : (
        <div className="muted">
          {item.step?.name === 'launch' && item.step.status === 'error' ? 'The build stopped with an error. Ask Claude below to go on.' : finished ? `Claude finished the build run ${timeAgo(finished)}.` : 'Claude is not building right now.'}
        </div>
      )}
      <ol className="wk-build-rows">
        {rows.map((row) => (
          <li key={row.slice.id} className={`wk-build-row wk-build-${row.state}`}>
            <span className="hub-code">{row.slice.id}</span>
            <span className="wk-build-title">{row.slice.title}</span>
            <span className={`wk-build-chip wk-build-chip-${row.state}`}>{ROW_LABEL[row.state]}</span>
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
