import { WaitPanel } from './WaitPanel'
import { AreaTag } from './AreaTag'
import { AutomationPanel } from './AutomationPanel'
import { OrchestratorPanel } from './OrchestratorPanel'
import { useMachines } from '../lib/machines'
import { MachinePicker, notReady } from '../components/MachinePicker'
import { XIcon } from '@primer/octicons-react'
import { type FormEvent, useEffect, useMemo, useState } from 'react'
import { fetchReview, startClaudeRun } from '../api'
import { ClaudeText } from '../components/Markdown'
import { FindBar } from '../components/FindBar'
import { formatDuration, useElapsed } from '../lib/duration'
import type { ReviewTarget } from '../review/types'
import { useClaudeRun } from '../review/useClaudeRun'
import { StartWorkButton } from '../work/WorkPages'
import { NeedsYouList } from '../work/TodayPage'
import { buildToday } from '../work/today'
import { fetchWorkList, type WorkView } from '../api'
import { useMergeQueue } from '../lib/mergeQueue'
import { projectNeedsYou } from './attention'
import { FINISHED_OPEN, splitProjects } from './hubFold'
import { Drawer, HubTopBar, shortTitle, StatusDot, StatusFilter } from './Chrome'
import {
  type HubPr,
  type HubProject,
  nextUp,
  parallelGroups,
  PR_STATUSES,
  prLink,
  projectLink,
  railsOf,
  restackPlan,
  shapeOf,
  showingStatuses,
  STATUS_ACTION,
  STATUS_LABEL,
  STATUS_SHORT,
  statusCounts,
  summaryOf,
  treeRows,
} from './hub'
import { restackPrompt } from './prompts'
import { useHub, useStatusFilter } from './useHub'

const StatusBar = ({ prs }: { prs: HubPr[] }) => (
  <span className="hub-bar" role="img" aria-label={summaryOf(prs)}>
    {statusCounts(prs).map(([status, count]) => (
      <span key={status} className={`hub-bar-part hub-fill-${status}`} style={{ flexGrow: count }} />
    ))}
  </span>
)

const Legend = () => (
  <div className="hub-legend muted">
    <strong>PR status</strong>
    {PR_STATUSES.filter((status) => status !== 'closed').map((status) => (
      <span key={status}>
        <StatusDot status={status} />
        {STATUS_LABEL[status]}
      </span>
    ))}
  </div>
)

const LinearNotice = ({ linear }: { linear: boolean }) =>
  linear ? null : (
    <div className="banner">
      Linear is not connected, so a project only shows PRs that carry its ticket id in the title and no sub-tickets. Add a Linear API key in
      Settings (the gear, top right).
    </div>
  )

export const HubPage = () => {
  const { hub, loading, error, add, remove } = useHub()
  const [ticket, setTicket] = useState('')
  const machines = useMachines()
  const [machine, setMachine] = useState<string | null>(null)
  const [machineError, setMachineError] = useState<string | null>(null)
  const chosenMachine = machine ?? machines.defaultMachine
  const { entries: queue } = useMergeQueue()
  const [work, setWork] = useState<WorkView[]>([])
  const [finishedOpen, setFinishedOpen] = useState(() => window.localStorage.getItem(FINISHED_OPEN) === 'true')
  useEffect(() => {
    document.title = 'PR Review — Hub'
    fetchWorkList().then((answer) => setWork(answer.items), () => undefined)
  }, [])
  const toggleFinished = () => {
    const next = !finishedOpen
    setFinishedOpen(next)
    window.localStorage.setItem(FINISHED_OPEN, String(next))
  }
  const needsYou = buildToday(hub?.projects ?? [], queue, [], work, new Date()).needsYou
  const { active, finished } = splitProjects(hub?.projects ?? [])
  const submit = (event: FormEvent) => {
    event.preventDefault()
    const wanted = ticket.trim().toUpperCase()
    if (!wanted) return
    setMachineError(null)
    void add(wanted)
      .then(() => machines.chooseProject(wanted, chosenMachine))
      .then(() => setTicket(''))
      .catch((failure: unknown) => setMachineError(failure instanceof Error ? failure.message : String(failure)))
  }
  return (
    <div className="app">
      <HubTopBar crumbs={[{ label: 'Hub' }]} />
      <Drawer current={{}} />
      <main className="hub-page">
        <div className="hub-head hub-home-head">
          <h1>Projects</h1>
          <span className="muted hub-summary">
            {hub ? `${active.length} active${finished.length > 0 ? `, ${finished.length} finished` : ''}. ${needsYou.length === 0 ? 'Nothing needs you.' : `${needsYou.length} thing${needsYou.length === 1 ? '' : 's'} need${needsYou.length === 1 ? 's' : ''} you.`}` : ''}
          </span>
          <span className="file-spacer" />
          <StartWorkButton />
        </div>
        {error && <div className="banner banner-error">{error}</div>}
        {machineError && <div className="banner banner-error">The project was added, but its machine was not saved: {machineError}</div>}
        {hub && <LinearNotice linear={hub.linear} />}
        <NeedsYouList entries={needsYou} loading={!hub} />
        <div className="hub-group-head">
          <h2>Projects</h2>
          <form className="hub-add" onSubmit={submit}>
            <label htmlFor="hub-ticket" className="muted">
              Add a project by its parent ticket
            </label>
            <input id="hub-ticket" value={ticket} onChange={(event) => setTicket(event.target.value)} placeholder="ANCR-1234" spellCheck={false} />
            {ticket.trim() && machines.loaded && (
              <MachinePicker compact id="hub-machine" machines={machines.machines} loads={machines.loads} loadsLoading={machines.loadsLoading} value={chosenMachine} onChange={setMachine} />
            )}
            <button className="btn" type="submit" disabled={loading || !ticket.trim() || notReady(machines.loads, chosenMachine)} title="Every Claude session of this project will run on the chosen machine">
              Add project
            </button>
          </form>
        </div>
        <p className="muted hub-lead">
          A project is one parent ticket. It collects your PRs linked to that ticket and to every sub-ticket under it, including side tasks you add
          later.
        </p>
        {!hub && loading && <div className="empty">Loading your projects…</div>}
        {hub?.projects.length === 0 && <div className="empty">No projects yet. Type a parent ticket id above to add the first one.</div>}
        {active.length + (finishedOpen ? finished.length : 0) > 0 && (
        <div className="hub-grid">
          {[...active, ...(finishedOpen ? finished : [])].map((project) => {
            const next = nextUp(project.prs)
            return (
              <div className={projectNeedsYou(project) ? 'hub-card attn-you' : 'hub-card'} key={project.ticket}>
                <button className="icon-button hub-card-remove" onClick={() => void remove(project.ticket)} title="Remove this project from the hub" aria-label={`Remove ${project.ticket}`}>
                  <XIcon size={16} />
                </button>
                <a href={projectLink(project.ticket)}>
                  <span className="hub-card-title">
                    <span className="hub-code">{project.ticket}</span>
                    <span>{project.title === project.ticket ? '' : project.title}</span>
                  </span>
                  <StatusBar prs={project.prs} />
                  <span className="muted hub-small">{summaryOf(project.prs)}</span>
                  {project.error && <span className="hub-small hub-text-changed">{project.error}</span>}
                  <span className="hub-card-facts hub-small">
                    <span className="muted">
                      Tickets <b>{project.tickets.length <= 1 ? 'parent only' : `parent + ${project.tickets.length - 1} sub-tickets`}</b>
                    </span>
                    <span className="muted">
                      Shape <b>{shapeOf(project.prs)}</b>
                    </span>
                    <span className="muted">
                      Next <b>{next ? `#${next.number} ${STATUS_ACTION[next.status]?.toLowerCase() ?? ''}` : 'nothing to do'}</b>
                    </span>
                  </span>
                </a>
              </div>
            )
          })}
        </div>
        )}
        {finished.length > 0 && (
          <button className="link-button hub-finished" onClick={toggleFinished} aria-expanded={finishedOpen}>
            {finishedOpen ? `Hide the ${finished.length} finished project${finished.length === 1 ? '' : 's'}` : `${finished.length} finished project${finished.length === 1 ? '' : 's'}: parent ticket done in Linear. Show`}
          </button>
        )}
        <Legend />
      </main>
      <FindBar />
    </div>
  )
}

interface RestackProps {
  project: HubProject
  onClose: () => void
  onStarted: (ref: string) => void
}

const RestackDialog = ({ project, onClose, onStarted }: RestackProps) => {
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
      await startClaudeRun(rootRef, { kind: 'restack', prompt: restackPrompt(root.repo, steps), path: target.cwd, sessionId: target.sessionId, resume: target.started })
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
            {root ? ` onto the new #${root.number}` : ''}?
          </strong>
        </header>
        <div className="restack-body">
          <p className="muted">Claude on dev-vm rebases each branch onto its updated parent, bottom first, runs the tests of the touched packages, and pushes.</p>
          <ol className="restack-list">
            {steps.map((step) => (
              <li key={step.pr.number}>
                <span className="hub-code">#{step.pr.number}</span>
                <span className="restack-title">{shortTitle(step.pr.title)}</span>
                <span className="muted">onto #{step.onto.number}</span>
              </li>
            ))}
          </ol>
          <ul className="restack-notes">
            <li>Each branch is force-pushed with lease: if someone else pushed to it meanwhile, that branch is skipped and reported.</li>
            <li>A conflict Claude cannot resolve safely stops the run there. Branches already done stay done; the rest stay as they are.</li>
            <li>An approved PR flips to “Changed since approval” only if its own diff changed.</li>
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
            <button className="btn restack-go" onClick={() => void start()} disabled={!target || starting || steps.length === 0}>
              {starting ? 'Starting…' : `Restack ${steps.length} PR${steps.length === 1 ? '' : 's'}`}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

const RestackRun = ({ runRef, onDone }: { runRef: string; onDone: () => void }) => {
  const run = useClaudeRun(runRef)
  const running = run?.kind === 'restack' && run.status === 'running'
  const elapsed = useElapsed(running ? (run?.startedAt ?? null) : null)
  const finished = run?.kind === 'restack' && run.status !== 'running'
  useEffect(() => {
    if (finished) onDone()
  }, [finished, onDone])
  if (!run || run.kind !== 'restack') return null
  const latest = run.events.filter((event) => event.t === 'tool').slice(-1)[0]?.text
  return (
    <div className={`review-status ${running ? 'review-status-working' : 'review-status-done'}`}>
      <div className="review-status-title">
        {running && <span className="spinner" />}
        {running ? `Claude is restacking · ${formatDuration(elapsed)}` : run.status === 'done' ? 'Restack finished' : 'Restack failed'}
      </div>
      {running && latest && <div className="muted review-status-tool">{latest}</div>}
      {!running && run.result && <ClaudeText text={run.result} />}
      <a href={`?pr=${encodeURIComponent(runRef)}&tab=console`}>Open the console of that session</a>
    </div>
  )
}

export const ProjectPage = ({ ticket }: { ticket: string }) => {
  const { hub, loading, error, add, refresh } = useHub()
  const project = hub?.projects.find((candidate) => candidate.ticket === ticket) ?? null
  const projectMachines = useMachines()
  const [restacking, setRestacking] = useState(false)
  const [runRef, setRunRef] = useState<string | null>(null)
  useEffect(() => {
    document.title = `${ticket} — PR Review`
  }, [ticket])
  const { hidden, clear: showAll } = useStatusFilter()
  const rows = useMemo(() => (project ? treeRows(showingStatuses(project.prs, hidden)) : []), [project, hidden])
  const groups = useMemo(() => (project ? parallelGroups(project.prs) : []), [project])
  const plan = useMemo(() => (project ? restackPlan(project.prs) : []), [project])
  const open = project?.prs.filter((pr) => pr.state === 'open') ?? []
  return (
    <div className="app">
      <HubTopBar crumbs={[{ label: 'Hub', href: '?' }, { label: ticket }]} />
      <Drawer current={{ project: ticket }} />
      <main className="hub-page">
        {error && <div className="banner banner-error">{error}</div>}
        {!hub && loading && <div className="empty">Loading…</div>}
        {hub && !project && (
          <div className="empty">
            {ticket} is not one of your projects.{' '}
            <button className="link-button" onClick={() => void add(ticket)}>
              Add it
            </button>
          </div>
        )}
        {project && (
          <>
            <div className="hub-head">
              <span className="hub-code hub-code-big">{project.ticket}</span>
              <h1>{project.title === project.ticket ? 'Project' : project.title}</h1>
              <span className="muted" title="Every Claude session of this project runs on this machine">
                on {projectMachines.nameOf(projectMachines.projects[project.ticket] ?? null)}
              </span>
              {project.url && (
                <a href={project.url} target="_blank" rel="noreferrer">
                  Open in Linear
                </a>
              )}
              <AreaTag project={project.ticket} />
            </div>
            <WaitPanel ticket={project.ticket} />
            <StatusBar prs={project.prs} />
            {project.error && <div className="banner">{project.error}</div>}
            <LinearNotice linear={hub?.linear ?? true} />
            {runRef && <RestackRun runRef={runRef} onDone={() => void refresh(true)} />}
            <OrchestratorPanel ticket={project.ticket} />
            <AutomationPanel ticket={project.ticket} prs={project.prs} teamPrs={project.teamPrs ?? []} ticketStates={Object.fromEntries(project.tickets.map((entry) => [entry.id, entry.state]))} />
            <StatusFilter prs={project.prs} />
            <div className="project-layout">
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
              <aside className="project-side">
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
                {plan.length > 0 && (
                  <section className="hub-panel hub-panel-warn">
                    <h2>
                      {plan.length} PR{plan.length === 1 ? ' is' : 's are'} behind {plan.length === 1 ? 'its' : 'their'} parent
                    </h2>
                    <p className="muted">
                      A parent got new commits. {plan.map((step) => `#${step.pr.number}`).join(', ')} still sit on the old ones, so their diffs can show lines
                      that are no longer true.
                    </p>
                    <button className="btn restack-go" onClick={() => setRestacking(true)}>
                      Restack {plan.length} PR{plan.length === 1 ? '' : 's'}…
                    </button>
                  </section>
                )}
                <section className="hub-panel">
                  <h2>GitHub</h2>
                  <p className="muted">
                    {open.filter((pr) => pr.draft).length} open as draft · {open.filter((pr) => !pr.draft).length} ready for the team
                  </p>
                  <p className="muted">Merge order follows the tree: a PR can merge once everything under it is merged.</p>
                </section>
              </aside>
            </div>
          </>
        )}
      </main>
      {restacking && project && (
        <RestackDialog
          project={project}
          onClose={() => setRestacking(false)}
          onStarted={(ref) => {
            setRunRef(ref)
            setRestacking(false)
          }}
        />
      )}
      <FindBar />
    </div>
  )
}
