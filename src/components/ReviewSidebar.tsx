import { CheckIcon, DotFillIcon, SyncIcon } from '@primer/octicons-react'
import { randomId } from '../lib/randomId'
import { formatDuration } from '../lib/duration'
import { timeAgo } from '../lib/time'
import { depthsOf } from '../review/sections'
import type { Review } from '../review/useReview'
import type { TypeIndexState } from '../review/typeIndex'
import { OrderProgress } from './OrderProgress'
import { useEffect, useState } from 'react'
import { useMachines } from '../lib/machines'
import { MachinePicker, notReady } from './MachinePicker'
import { ActionButton } from './ActionButton'
import { fetchOrchestrator, forkPrFromLead } from '../api'

interface Props {
  review: Review
  branch: string
  prRef: string
  project: string | null | undefined
  progressOf: (sectionId: string) => { done: number; total: number }
  onSend: () => unknown
  onGenerate: () => unknown
  expectedOrderMs: number
  hasOrderHistory: boolean
  lastOrderMs: number | null
  orderCheckNote?: string | null
  overshotRepairId?: string | null
  typeIndex: TypeIndexState
}

const baseName = (path: string) => path.slice(path.lastIndexOf('/') + 1)

export const ReviewSidebar = ({
  review,
  branch,
  prRef,
  project,
  progressOf,
  onSend,
  onGenerate,
  expectedOrderMs,
  hasOrderHistory,
  lastOrderMs,
  orderCheckNote = null,
  overshotRepairId = null,
  typeIndex,
}: Props) => {
  const { state, cycle, sections, section, targets, targetsLoading, busy } = review
  const target = state.target
  const machines = useMachines(prRef)
  const [picked, setPicked] = useState<string | null>(null)
  const [changing, setChanging] = useState(false)
  const [machineError, setMachineError] = useState<string | null>(null)
  const { prKnown, prMachine, choosePr } = machines
  const projectMachine = project ? (machines.projects[project] ?? machines.defaultMachine) : null
  const machineSettled = target !== null || prMachine !== null
  const inherits = machines.loaded && prKnown && !machineSettled && projectMachine !== null
  const [inheritTry, setInheritTry] = useState(0)
  useEffect(() => {
    if (!inherits || !projectMachine) return
    let retry: number | undefined
    void choosePr(projectMachine).catch(() => {
      retry = window.setTimeout(() => setInheritTry((count) => count + 1), 3000)
    })
    return () => window.clearTimeout(retry)
  }, [inherits, projectMachine, choosePr, inheritTry])
  const [lead, setLead] = useState<string | null>(null)
  const [forking, setForking] = useState(false)
  const [forkError, setForkError] = useState<string | null>(null)
  useEffect(() => {
    if (!project || target) return
    let live = true
    fetchOrchestrator(project).then(
      (view) => live && setLead(view.lead?.title ?? null),
      () => undefined,
    )
    return () => {
      live = false
    }
  }, [project, target])
  const forkLead = () => {
    setForking(true)
    setForkError(null)
    return forkPrFromLead(prRef)
      .then(({ target: forked }) => review.chooseTarget(forked))
      .catch((failure: unknown) => setForkError(failure instanceof Error ? failure.message : String(failure)))
      .finally(() => setForking(false))
  }
  const askMachine = machines.loaded && prKnown && target === null && ((prMachine === null && project === null) || changing)
  const machineName = machines.nameOf(prMachine)
  const chosenMachine = picked ?? prMachine ?? machines.defaultMachine
  const startOn = () => {
    setMachineError(null)
    return choosePr(chosenMachine)
      .then(() => {
        setChanging(false)
        setPicked(null)
        if (targets) void review.refreshTargets()
      })
      .catch((failure: unknown) => setMachineError(failure instanceof Error ? failure.message : String(failure)))
  }
  const commentCount = cycle?.comments.length ?? 0
  const stepIds = new Set((sections ?? []).map((candidate) => candidate.id))
  const stepOfComment = (comment: { sectionId: string | null; path: string | null; lineKey: string | null }) =>
    comment.sectionId !== null && stepIds.has(comment.sectionId)
      ? comment.sectionId
      : ((sections ?? []).find((candidate) => comment.path !== null && comment.lineKey !== null && candidate.keys[comment.path]?.includes(comment.lineKey))?.id ?? null)
  const commentsByStep = new Map<string, number>()
  for (const comment of cycle?.comments ?? []) {
    const step = stepOfComment(comment)
    if (step !== null) commentsByStep.set(step, (commentsByStep.get(step) ?? 0) + 1)
  }
  const commentsIn = (sectionId: string) => commentsByStep.get(sectionId) ?? 0
  const depths = depthsOf(sections ?? [])
  const nextCycle = cycle ? cycle.number : state.cycles.length + 1

  return (
    <div className="review-side">
      <div className="target-box">
        {!review.loaded ? (
          <div className="target-line">
            <strong>Claude session</strong>
            <span className="muted">Loading…</span>
          </div>
        ) : target ? (
          <>
            <div className="target-line">
              <strong>Claude session</strong>
              <button className="link-button" onClick={() => review.chooseTarget(null)} disabled={busy}>
                Change
              </button>
            </div>
            <div className="muted target-detail" title={target.cwd}>
              {target.sessionId.slice(0, 8)} · {baseName(target.worktree)}
              {!target.started && ' · new'}
            </div>
          </>
        ) : lead && project ? (
          <>
            <div className="target-line">
              <strong>Claude session</strong>
            </div>
            <div className="target-actions">
              <ActionButton className="btn btn-primary" onClick={forkLead} disabled={forking} title={`A copy of the lead of ${project} (${lead}) becomes this PR's session, in this PR's own checkout on the lead's machine. It knows the whole feature; the lead does not see this chat.`}>
                {forking ? 'Copying the lead…' : 'Fork from the feature lead'}
              </ActionButton>
              <button className="btn" onClick={() => setLead(null)} disabled={forking}>
                Other session
              </button>
            </div>
            {forkError && <div className="hub-text-changed target-detail">{forkError}</div>}
          </>
        ) : !machines.loaded || !prKnown || (!machineSettled && !askMachine) ? (
          <div className="target-line">
            <strong>Claude session</strong>
            <span className="muted">Loading…</span>
          </div>
        ) : askMachine ? (
          <>
            <div className="target-line">
              <strong>Where should Claude work on this PR?</strong>
            </div>
            <MachinePicker machines={machines.machines} loads={machines.loads} loadsLoading={machines.loadsLoading} value={chosenMachine} onChange={setPicked} />
            <div className="target-actions">
              <ActionButton className="btn btn-primary" onClick={startOn} disabled={notReady(machines.loads, chosenMachine)} title="Sessions and the checkout of this PR will live on this machine">
                Start on {machines.nameOf(chosenMachine)}
              </ActionButton>
              {changing && (
                <button className="btn" onClick={() => setChanging(false)}>
                  Cancel
                </button>
              )}
            </div>
            {machineError && <div className="hub-text-changed target-detail">{machineError}</div>}
          </>
        ) : (
          <>
            <div className="target-line">
              <strong>Claude session on {machineName}</strong>
              <button className="link-button" onClick={() => setChanging(true)} disabled={targetsLoading}>
                Change machine
              </button>
            </div>
            <div className="target-actions">
              <ActionButton className="btn btn-primary" onClick={() => review.startNewSession()} disabled={targetsLoading} title={`Start a new Claude session on ${branch}. Creates the worktree on ${machineName} if there is none.`}>
                New session
              </ActionButton>
              <ActionButton className="btn" onClick={() => review.refreshTargets()} disabled={targetsLoading}>
                {targetsLoading ? `Looking on ${machineName}…` : targets ? 'Refresh sessions' : 'Find sessions'}
              </ActionButton>
            </div>
            {targets?.worktrees.length === 0 && !targetsLoading && (
              <div className="muted target-detail">
                No checkout of <code>{branch}</code> on {machineName}.{targets.canCreate ? ' “New session” creates one.' : ''}
              </div>
            )}
            {targets?.worktrees.map((tree) => (
              <div className="target-tree" key={tree.path}>
                <div className="muted target-detail" title={tree.path}>
                  {baseName(tree.path)}
                </div>
                <button
                  className="session-row"
                  onClick={() =>
                    review.chooseTarget({ cwd: tree.path, worktree: tree.path, sessionId: randomId(), started: false })
                  }
                >
                  <span className="session-title">+ New session</span>
                </button>
                {tree.sessions.map((session) => (
                  <button
                    className="session-row"
                    key={session.id}
                    title={`${session.cwd}\n${session.id}`}
                    onClick={() =>
                      review.chooseTarget({ cwd: session.cwd, worktree: tree.path, sessionId: session.id, started: true })
                    }
                  >
                    <span className="session-title">{session.title || session.id.slice(0, 8)}</span>
                    <span className="muted">{timeAgo(session.updatedAt)}</span>
                  </button>
                ))}
              </div>
            ))}
          </>
        )}
      </div>

      <ActionButton className="btn btn-primary wide" onClick={onSend} disabled={!target || busy || review.holdChecking || commentCount === 0}>
        {busy && review.run?.kind === 'review' ? 'Claude is working…' : review.holdChecking ? 'Checking the branch…' : review.held ? `Waiting for the branch (${commentCount})` : `Send review (${commentCount})`}
      </ActionButton>

      {busy && review.run?.kind === 'order' ? (
        <OrderProgress run={review.run} expectedMs={expectedOrderMs} hasHistory={hasOrderHistory} />
      ) : (
        <ActionButton className="btn wide" onClick={onGenerate} disabled={!target || busy}>
          <SyncIcon size={16} />
          {busy && review.run?.kind === 'order'
            ? 'Claude is ordering…'
            : sections
              ? `Regenerate order (cycle ${nextCycle})`
              : `Generate review order (cycle ${nextCycle})`}
        </ActionButton>
      )}
      {lastOrderMs !== null && !busy && <div className="muted review-hint">Last ordering took {formatDuration(lastOrderMs)}.</div>}
      {orderCheckNote && <div className="muted review-hint">{orderCheckNote}</div>}
      {overshotRepairId && !busy && (
        <div className="review-hint">
          <span className="hub-text-changed">The repair changed more steps than it was asked to.</span>{' '}
          <button className="link-button" onClick={() => review.keepFirstOrder(overshotRepairId)} title="Puts back the order as it was before the repair. Your viewed lines and comments stay.">
            Keep first order
          </button>
        </div>
      )}
      {review.orderBlocked && !busy && (
        <div className="review-hint order-blocked">
          <div>This Claude session is still busy on {machineName}, so the order could not start.</div>
          <div className="carry-row">
            <button className="btn" onClick={() => review.retryOrder(false)}>
              Try again
            </button>
            <button className="btn" onClick={() => review.retryOrder(true)} title="Starts a fresh Claude session for this PR. It does not remember the earlier conversation; the order rules and the lines are sent again in full.">
              Order in a new session
            </button>
            <button className="link-button" onClick={review.dismissOrderBlocked}>
              Dismiss
            </button>
          </div>
        </div>
      )}
      {typeIndex.status === 'unavailable' && (
        <div className="muted review-hint">
          Drill-in: <span className="hub-text-changed">by name only. {typeIndex.reason}</span>{' '}
          <button className="link-button" onClick={typeIndex.retry}>
            Try again
          </button>
        </div>
      )}

      {!sections && (
        <div className="muted review-hint">
          Claude splits what you have not viewed yet into small sections ordered as a call tree: callers first. You can already leave comments from the
          Files view.
        </div>
      )}

      <ul className="tree">
        {(sections ?? []).map((item) => {
          const { done, total } = progressOf(item.id)
          const comments = commentsIn(item.id)
          return (
            <li key={item.id}>
              <button
                className={`tree-row section-row${section?.id === item.id ? ' section-on' : ''}${done === total ? ' tree-done' : ''}`}
                style={{ paddingLeft: 8 + (depths.get(item.id) ?? 0) * 14 }}
                onClick={() => review.selectSection(item.id)}
                title={item.why}
              >
                <span className="tree-name">{item.title}</span>
                {item.changedSinceLastCycle && (
                  <span className="pending" title="Changed since the previous cycle">
                    <DotFillIcon size={12} />
                  </span>
                )}
                {comments > 0 && <span className="counter">{comments}</span>}
                {done === total ? (
                  <span className="tree-check">
                    <CheckIcon size={12} />
                  </span>
                ) : (
                  <span className="tree-count">
                    {done}/{total}
                  </span>
                )}
              </button>
            </li>
          )
        })}
      </ul>

    </div>
  )
}
