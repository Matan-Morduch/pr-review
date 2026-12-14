import { keptOld } from '../lib/urlParam'
import { plainTool } from '../lib/plainRun'
import { useEffect, useMemo, useState } from 'react'
import { cancelQueuedRun, fetchOrchestrator, fetchReview, startOrQueueClaudeRun } from '../api'
import { ActionButton } from '../components/ActionButton'
import { ClaudeText } from '../components/Markdown'
import { formatDuration, useElapsed } from '../lib/duration'
import type { ReviewTarget } from '../review/types'
import { useClaudeRunAndQueue } from '../review/useClaudeRun'
import { shortTitle, StatusDot } from './Chrome'
import { type HubPr, type HubProject, parallelGroups, prLink, railsOf, restackPlan, showingStatuses, STATUS_ACTION, STATUS_LABEL, STATUS_SHORT, statusCounts, summaryOf, treeRows } from './hub'
import { restackPrompt } from './prompts'
import { useStatusFilter } from './useHub'

export const StatusBar = ({ prs }: { prs: HubPr[] }) => (
  <span className="hub-bar" role="img" aria-label={summaryOf(prs)}>
    {statusCounts(prs).map(([status, count]) => (
      <span key={status} className={`hub-bar-part hub-fill-${status}`} style={{ flexGrow: count }} />
    ))}
  </span>
)

export const LinearNotice = ({ linear }: { linear: boolean }) =>
  linear ? null : (
    <div className="banner">
      Linear is not connected, so a project only shows PRs that carry its ticket id in the title and no sub-tickets. Add a Linear API key in
      Settings (the gear, top right).
    </div>
  )

export const useLeadRedirect = (ticket: string): boolean => {
  const classic = new URLSearchParams(window.location.search).get('classic') === '1'
  const [checking, setChecking] = useState(!classic)
  useEffect(() => {
    if (classic) return
    let live = true
    fetchOrchestrator(ticket).then(
      (view) => {
        if (!live) return
        if (view.lead) window.location.replace(`?${keptOld()}work=${view.lead.id}`)
        else setChecking(false)
      },
      () => live && setChecking(false),
    )
    return () => {
      live = false
    }
  }, [ticket, classic])
  return checking
}

export const ProjectTree = ({ project }: { project: HubProject }) => {
  const { hidden, clear: showAll } = useStatusFilter()
  const rows = useMemo(() => treeRows(showingStatuses(project.prs, hidden)), [project, hidden])
  return (
    <section className="pr-tree" aria-label="PR tree">
      <div className="pr-tree-head muted">
        <span className="branch">base branch</span>
        each PR sits under the PR it is based on
      </div>
      {rows.length === 0 && project.prs.length === 0 && <div className="empty">No PRs of yours found for this project yet.</div>}
      {rows.length === 0 && project.prs.length > 0 && (
        <div className="empty">
          None of the {project.prs.length} PRs has a chosen status.{' '}
          <button className="link-button" onClick={showAll}>
            Show all
          </button>
        </div>
      )}
      {rows.length > 0 && rows.length < project.prs.length && (
        <div className="pr-tree-hidden muted">
          Showing {rows.length} of {project.prs.length} PRs. A PR whose parent is hidden sits under its nearest shown ancestor.
        </div>
      )}
      {rows.map(({ pr, depth, last, guides }) => (
        <div className="pr-tree-row" key={pr.number} style={railsOf(depth, last, guides)}>
          <StatusDot status={pr.status} />
          <a className="pr-tree-main" href={prLink(pr)} title={pr.title}>
            <span className="pr-tree-title">
              <span className="hub-code">#{pr.number}</span> {pr.bug && <span className="bug-chip">bug</span>} {shortTitle(pr.title)}
            </span>
            <span className="pr-tree-detail muted">
              <span className={`hub-text-${pr.status}`}>{STATUS_LABEL[pr.status]}</span>
              {pr.detail && ` · ${pr.detail}`}
              {pr.behindParent && <span className="hub-text-changed"> · behind its parent</span>}
              {pr.state === 'open' && !pr.draft && ' · ready for the team on GitHub'}
            </span>
          </a>
          <span className="pr-tree-size muted">+{pr.additions.toLocaleString('en-US')}</span>
          {STATUS_ACTION[pr.status] ? (
            <a className="btn pr-tree-action" href={prLink(pr)}>
              {STATUS_ACTION[pr.status]}
            </a>
          ) : pr.status === 'waiting' ? (
            <a className="pr-tree-action pr-tree-quiet" href={prLink(pr)}>
              Open anyway
            </a>
          ) : (
            <span className="pr-tree-action" />
          )}
        </div>
      ))}
    </section>
  )
}

export const ProjectSide = ({ project, onRestack }: { project: HubProject; onRestack: () => void }) => {
  const groups = useMemo(() => parallelGroups(project.prs), [project])
  const plan = useMemo(() => restackPlan(project.prs), [project])
  const open = project.prs.filter((pr) => pr.state === 'open')
  const merged = plan.filter((step) => step.ontoMerged)
  const stacked = open.some((pr) => pr.parent !== null)
  return (
    <>
      <section className="hub-panel">
        <h2>Reviewable in parallel now</h2>
        {groups.length === 0 && <p className="muted">Nothing right now: at most one PR is open for review at each point of the stack.</p>}
        {groups.map((group) => (
          <div key={group[0].number} className="hub-panel-group">
            <p className="muted">
              {group[0].parent === null ? 'Separate roots, not built on each other.' : `Their parent #${group[0].parent} is done and they do not depend on each other.`}
            </p>
            {group.map((pr) => (
              <a className="hub-panel-row" key={pr.number} href={prLink(pr)}>
                <span className="hub-code">#{pr.number}</span>
                <span className="hub-panel-title">{shortTitle(pr.title)}</span>
                <span className={`hub-text-${pr.status}`}>{STATUS_SHORT[pr.status]}</span>
              </a>
            ))}
          </div>
        ))}
      </section>
      {plan.length > 0 ? (
        <section className="hub-panel hub-panel-warn">
          <h2>Update the stack: {plan.length} PR{plan.length === 1 ? '' : 's'}</h2>
          <p className="muted">
            {merged.length > 0 ? `#${merged.map((step) => step.onto.number).filter((number, position, all) => all.indexOf(number) === position).join(', #')} is merged, so the PRs on it move onto ${merged[0].onto.baseRef} without its commits. ` : ''}
            {plan.length > merged.length ? 'A parent got new commits. ' : ''}
            {plan.map((step) => `#${step.pr.number}`).join(', ')} get rebased one by one, bottom first, so their diffs show only their own changes.
          </p>
          <button className="btn restack-go" onClick={onRestack}>
            Update the stack ({plan.length} PR{plan.length === 1 ? '' : 's'})…
          </button>
        </section>
      ) : (
        stacked && (
          <section className="hub-panel">
            <h2>Update the stack</h2>
            <p className="muted">Every PR sits on top of its parent. When a parent gets new commits or is merged, this offers to rebase the PRs on it one by one.</p>
            <button className="btn" disabled>
              Stack is up to date
            </button>
          </section>
        )
      )}
      <section className="hub-panel">
        <h2>GitHub</h2>
        <p className="muted">
          {open.filter((pr) => pr.draft).length} open as draft · {open.filter((pr) => !pr.draft).length} ready for the team
        </p>
        <p className="muted">Merge order follows the tree: a PR can merge once everything under it is merged.</p>
      </section>
    </>
  )
}

interface RestackProps {
  project: HubProject
  onClose: () => void
  onStarted: (ref: string) => void
}

export const RestackDialog = ({ project, onClose, onStarted }: RestackProps) => {
  const steps = useMemo(() => restackPlan(project.prs), [project])
  const root = steps[0]?.onto
  const rootRef = root ? `${root.repo}#${root.number}` : null
  const [target, setTarget] = useState<ReviewTarget | null | undefined>(undefined)
  const [failure, setFailure] = useState<string | null>(null)
  const [starting, setStarting] = useState(false)
  useEffect(() => {
    if (!rootRef) return
    fetchReview(rootRef)
      .then(({ review }) => setTarget((review as { target?: ReviewTarget | null } | null)?.target ?? null))
      .catch(() => setTarget(null))
  }, [rootRef])
  const start = async () => {
    if (!root || !rootRef || !target) return
    setStarting(true)
    try {
      await startOrQueueClaudeRun(rootRef, { kind: 'restack', prompt: restackPrompt(root.repo, steps), path: target.cwd, sessionId: target.sessionId, resume: target.started })
      onStarted(rootRef)
    } catch (error) {
      setFailure(error instanceof Error ? error.message : String(error))
      setStarting(false)
    }
  }
  return (
    <div className="dialog-backdrop" onClick={onClose}>
      <div className="dialog restack-dialog" role="dialog" aria-label="Restack" onClick={(event) => event.stopPropagation()}>
        <header className="dialog-head">
          <strong>
            Restack {steps.length} PR{steps.length === 1 ? '' : 's'}
            {root ? (steps[0]?.ontoMerged ? ` now that #${root.number} is merged` : ` onto the new #${root.number}`) : ''}?
          </strong>
        </header>
        <div className="restack-body">
          <p className="muted">Claude, in the session of #{root?.number}, rebases each branch onto its updated parent, bottom first, runs the tests of the touched packages, and pushes. A PR whose parent is merged moves onto the parent's base without the parent's commits, and its PR is pointed there.</p>
          <ol className="restack-list">
            {steps.map((step) => (
              <li key={step.pr.number}>
                <span className="hub-code">#{step.pr.number}</span>
                <span className="restack-title">{shortTitle(step.pr.title)}</span>
                <span className="muted">{step.ontoMerged ? `onto ${step.onto.baseRef} (#${step.onto.number} merged)` : `onto #${step.onto.number}`}</span>
              </li>
            ))}
          </ol>
          <ul className="restack-notes">
            <li>Each branch is force-pushed with lease: if someone else pushed to it meanwhile, that branch is skipped and reported.</li>
            <li>A conflict Claude cannot resolve safely stops the run there. Branches already done stay done; the rest stay as they are.</li>
            <li>An approved PR flips to “Changed since approval” only if its own diff changed.</li>
            <li>If Claude is already working in #{root?.number}, the restack waits and starts on its own when that run finishes, with the plan as it stands then.</li>
          </ul>
          {target === null && root && (
            <div className="banner">
              The restack runs in the Claude session of #{root.number}, and that PR has none yet. <a href={prLink(root)}>Open #{root.number}</a>, pick a
              session in the Review sidebar, then come back.
            </div>
          )}
          {failure && <div className="banner banner-error">{failure}</div>}
          <div className="composer-actions">
            <button className="btn" onClick={onClose}>
              Cancel
            </button>
            <ActionButton className="btn restack-go" onClick={() => start()} disabled={!target || starting || steps.length === 0}>
              {starting ? 'Starting…' : `Restack ${steps.length} PR${steps.length === 1 ? '' : 's'}`}
            </ActionButton>
          </div>
        </div>
      </div>
    </div>
  )
}

export const RestackRun = ({ runRef, onDone }: { runRef: string; onDone: () => void }) => {
  const { run, queued } = useClaudeRunAndQueue(runRef)
  const waiting = queued?.kind === 'restack' ? queued : null
  const running = run?.kind === 'restack' && run.status === 'running'
  const elapsed = useElapsed(running ? (run?.startedAt ?? null) : null)
  const finished = !waiting && run?.kind === 'restack' && run.status !== 'running'
  useEffect(() => {
    if (finished) onDone()
  }, [finished, onDone])
  const number = runRef.split('#')[1]
  if (waiting) {
    return (
      <div className={`review-status ${waiting.skipped ? 'review-status-done' : 'review-status-working'}`}>
        <div className="review-status-title">
          {!waiting.skipped && <span className="spinner" />}
          {waiting.skipped ? 'Queued restack did not start' : `Restack queued · waits for Claude's ${waiting.waitingOnKind ?? 'current'} run in #${number}`}
        </div>
        {waiting.skipped ? <div className="muted">{waiting.skipped}</div> : <div className="muted">It starts on its own when that run finishes.</div>}
        <ActionButton className="btn" onClick={() => cancelQueuedRun(runRef).then(() => (waiting.skipped ? onDone() : undefined))}>
          {waiting.skipped ? 'Dismiss' : 'Cancel the queued restack'}
        </ActionButton>
      </div>
    )
  }
  if (!run || run.kind !== 'restack') return null
  const latest = run.events.filter((event) => event.t === 'tool').slice(-1)[0]?.text
  return (
    <div className={`review-status ${running ? 'review-status-working' : 'review-status-done'}`}>
      <div className="review-status-title">
        {running && <span className="spinner" />}
        {running ? `Claude is restacking · ${formatDuration(elapsed)}` : run.status === 'done' ? 'Restack finished' : 'Restack failed'}
      </div>
      {running && latest && <div className="muted review-status-tool" title={latest}>{plainTool(latest)}</div>}
      {!running && run.result && <ClaudeText text={run.result} />}
      <a href={`?pr=${encodeURIComponent(runRef)}&tab=console`}>Open the console of that session</a>
    </div>
  )
}
