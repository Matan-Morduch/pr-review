import { useCallback, useEffect, useRef, useState } from 'react'
import { fetchOrchestrator, fetchSessionContext, forkPrFromLead } from '../../api'
import { contextPercent } from '../../factory/context'
import { sessionWords } from '../../factory/sessionWords'
import { formatDuration, useElapsed } from '../../lib/duration'
import { useMachines } from '../../lib/machines'
import { useMachineDown } from '../../lib/machinesDown'
import { randomId } from '../../lib/randomId'
import { useTopic } from '../../lib/stream/useTopic'
import { timeAgo } from '../../lib/time'
import type { Review } from '../../review/useReview'
import { ActionButton } from '../ActionButton'
import { MachinePicker, notReady } from '../MachinePicker'
import { Caret } from '../../factory/ui/Caret'

const baseName = (path: string) => path.slice(path.lastIndexOf('/') + 1)
const builtWords = (built: { session: string; slice: string | null }, machine: string) => `${built.slice ?? 'This PR'} was built on ${machine}, in the session ${built.session}. Its checkout and sessions are there.`
const messageOf = (failure: unknown) => (failure instanceof Error ? failure.message : String(failure))

interface Props {
  review: Review
  branch: string
  prRef: string
  project: string | null | undefined
  open: boolean
  onOpen: (open: boolean) => void
  sideRun: string | null
}

const useSessionMachine = (review: Review, prRef: string, project: string | null | undefined) => {
  const target = review.state.target
  const machines = useMachines(prRef)
  const { prKnown, prMachine, choosePr } = machines
  const projectMachine = project ? (machines.projects[project] ?? machines.defaultMachine) : null
  const settled = target !== null || prMachine !== null
  const inherits = review.loaded && machines.loaded && prKnown && !settled && projectMachine !== null
  const [tries, setTries] = useState(0)
  useEffect(() => {
    if (!inherits || !projectMachine) return
    let retry: number | undefined
    void choosePr(projectMachine).catch(() => {
      retry = window.setTimeout(() => setTries((count) => count + 1), 3000)
    })
    return () => window.clearTimeout(retry)
  }, [inherits, projectMachine, choosePr, tries])
  return { machines, settled }
}

// The log learns how full the session is a moment after the run ends, so this follows the log and not the run.
const useContextShare = (sessionId: string | null) => {
  const [known, setKnown] = useState<{ sessionId: string; share: number | null } | null>(null)
  const load = useCallback(async () => {
    if (!sessionId) return
    const answer = await fetchSessionContext(sessionId).catch(() => null)
    if (answer) setKnown({ sessionId, share: contextPercent(answer.context, answer.window) })
  }, [sessionId])
  useTopic(sessionId ? ['events'] : null, load)
  return known?.sessionId === sessionId ? known.share : null
}

export const SessionChip = ({ review, branch, prRef, project, open, onOpen, sideRun }: Props) => {
  const { state, run, busy, targets, targetsLoading } = review
  const target = state.target
  const { machines, settled } = useSessionMachine(review, prRef, project)
  const { prKnown, prMachine } = machines
  const share = useContextShare(target?.sessionId ?? null)
  const elapsed = useElapsed(busy ? (run?.startedAt ?? null) : null)
  const [dropped, setDropped] = useState<typeof target>(null)
  const [picked, setPicked] = useState<string | null>(null)
  const [changing, setChanging] = useState(false)
  const [machineError, setMachineError] = useState<string | null>(null)
  const [lead, setLead] = useState<string | null>(null)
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
  const box = useRef<HTMLDivElement>(null)
  const close = useCallback(() => onOpen(false), [onOpen])
  useEffect(() => {
    if (!open) return
    const onPointer = (event: MouseEvent) => !box.current?.contains(event.target as Node) && close()
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.stopPropagation()
      close()
    }
    document.addEventListener('mousedown', onPointer)
    document.addEventListener('keydown', onKey, true)
    return () => {
      document.removeEventListener('mousedown', onPointer)
      document.removeEventListener('keydown', onKey, true)
    }
  }, [open, close])

  const forkLead = () => {
    setForkError(null)
    return forkPrFromLead(prRef)
      .then(({ target: forked, run }) => review.chooseForkedTarget(forked, run.id))
      .catch((failure: unknown) => setForkError(messageOf(failure)))
  }
  const askMachine = machines.loaded && prKnown && target === null && ((prMachine === null && project === null) || changing)
  const machineName = machines.nameOf(prMachine)
  const chosenMachine = picked ?? prMachine ?? machines.defaultMachine
  const startOn = () => {
    setMachineError(null)
    return machines
      .choosePr(chosenMachine)
      .then(() => {
        setChanging(false)
        setPicked(null)
        return review.startHere()
      })
      .catch((failure: unknown) => setMachineError(messageOf(failure)))
  }
  const loading = !review.loaded || !machines.loaded || !prKnown || (!settled && !askMachine && !lead)
  const down = useMachineDown(prMachine) !== null
  const words = sessionWords({ hasSession: target !== null, loading, machine: machineName, down, busyFor: busy ? formatDuration(elapsed) : null, share, sideRun })

  const wayBack = !target && dropped && !loading && (
    <button className="link-button target-detail" onClick={() => review.chooseTarget(dropped)}>
      Keep session {dropped.sessionId.slice(0, 8)}
    </button>
  )

  const body = () => {
    if (loading) return <div className="muted">Loading…</div>
    if (target)
      return (
        <>
          <div className="target-line">
            <strong>Session {target.sessionId.slice(0, 8)}</strong>
            <button className="link-button" onClick={() => {
                setDropped(target)
                review.chooseTarget(null)
              }}
              disabled={busy}
            >
              Change
            </button>
          </div>
          <div className="muted target-detail">
            On {machineName}, in {baseName(target.worktree)}
            {!target.started && ' · new'}
          </div>
          {down && <div className="target-detail">{machineName} does not answer. This session waits until it is back.</div>}
          <div className="muted target-detail">{share === null ? 'How full its context is shows after its next answer.' : `Its context is ${share}% full.`}</div>
        </>
      )
    if (lead && project && !machines.prBuiltOn)
      return (
        <>
          <strong>Choose where Claude works</strong>
          <div className="target-actions">
            <ActionButton className="btn" onClick={forkLead} busyText="Copying the lead…" title={`A copy of the lead of ${project} (${lead}) becomes this PR's session, in this PR's own checkout on the lead's machine. It knows the whole feature; the lead does not see this chat.`}>
              Fork from the feature lead
            </ActionButton>
            <button className="btn" onClick={() => setLead(null)}>
              Other session
            </button>
          </div>
          {forkError && <div className="hub-text-changed target-detail">{forkError}</div>}
        </>
      )
    if (askMachine)
      return (
        <>
          <strong>Where should Claude work on this PR?</strong>
          <MachinePicker machines={machines.machines} loads={machines.loads} loadsLoading={machines.loadsLoading} value={chosenMachine} onChange={setPicked} />
          <div className="target-actions">
            <ActionButton className="btn" busyText="Starting…" onClick={startOn} disabled={notReady(machines.loads, chosenMachine)} title="Sessions and the checkout of this PR will live on this machine">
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
      )
    return (
      <>
        <div className="target-line">
          <strong>Choose a session on {machineName}</strong>
          <button className="link-button" onClick={() => setChanging(true)} disabled={targetsLoading}>
            Change machine
          </button>
        </div>
        {machines.prBuiltOn && <div className="muted target-detail">{builtWords(machines.prBuiltOn, machines.nameOf(machines.prBuiltOn.machine))}</div>}
        <div className="target-actions">
          <ActionButton className="btn" onClick={() => review.startNewSession()} disabled={targetsLoading} title={`Start a new Claude session on ${branch}. Creates the worktree on ${machineName} if there is none.`}>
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
            <div className="muted target-detail">{baseName(tree.path)}</div>
            <button className="session-row" onClick={() => review.chooseTarget({ cwd: tree.path, worktree: tree.path, sessionId: randomId(), started: false })}>
              <span className="session-title">+ New session</span>
            </button>
            {tree.sessions.map((session) => (
              <button className="session-row" key={session.id} title={`${session.cwd}\n${session.id}`} onClick={() => review.chooseTarget({ cwd: session.cwd, worktree: tree.path, sessionId: session.id, started: true })}>
                <span className="session-title">{session.title || session.id.slice(0, 8)}</span>
                <span className="muted">{timeAgo(session.updatedAt)}</span>
              </button>
            ))}
          </div>
        ))}
      </>
    )
  }

  return (
    <div className="pr-chip" ref={box}>
      <button type="button" className="sf-btn" onClick={() => onOpen(!open)} aria-expanded={open} title="The Claude session of this PR: its machine, whether it is free, and how full its context is">
        {(busy || (sideRun && !target)) && !down && <span className="sf-spin" />}
        {words} <Caret />
      </button>
      {open && (
        <div className="pr-session" role="dialog" aria-label="Claude session">
          {sideRun && !target && !loading && <div className="muted target-detail">Claude is {sideRun} on {machineName}, in a run of its own. This PR has no session of its own yet.</div>}
          {body()}
          {wayBack}
        </div>
      )}
    </div>
  )
}
