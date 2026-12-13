import { WaitPanel } from './WaitPanel'
import { AreaTag } from './AreaTag'
import { AutomationPanel } from './AutomationPanel'
import { OrchestratorPanel } from './OrchestratorPanel'
import { useMachines } from '../lib/machines'
import { MachinePicker, notReady } from '../components/MachinePicker'
import { XIcon } from '@primer/octicons-react'
import { type FormEvent, useEffect, useState } from 'react'
import { ActionButton, BusyButton, useAction } from '../components/ActionButton'
import { FindBar } from '../components/FindBar'
import { StartWorkButton } from '../work/WorkPages'
import { NeedsYouList } from '../work/TodayPage'
import { buildToday } from '../work/today'
import { fetchWorkList, type WorkView } from '../api'
import { useMergeQueue } from '../lib/mergeQueue'
import { projectNeedsYou } from './attention'
import { FINISHED_OPEN, splitProjects } from './hubFold'
import { Drawer, HubTopBar, StatusDot, StatusFilter } from './Chrome'
import {
  nextUp,
  PR_STATUSES,
  projectLink,
  shapeOf,
  STATUS_ACTION,
  STATUS_LABEL,
  summaryOf,
} from './hub'
import { LinearNotice, ProjectSide, ProjectTree, RestackDialog, RestackRun, StatusBar, useLeadRedirect } from './ProjectParts'
import { useHub } from './useHub'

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
  const adding = useAction()
  const submit = (event: FormEvent) => {
    event.preventDefault()
    const wanted = ticket.trim().toUpperCase()
    if (!wanted) return
    setMachineError(null)
    void adding.run(() => add(wanted)
      .then(() => machines.chooseProject(wanted, chosenMachine))
      .then(() => setTicket(''))
      .catch((failure: unknown) => setMachineError(failure instanceof Error ? failure.message : String(failure))))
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
            <BusyButton className="btn" type="submit" busy={adding.busy} disabled={loading || !ticket.trim() || notReady(machines.loads, chosenMachine)} title="Every Claude session of this project will run on the chosen machine">
              Add project
            </BusyButton>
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
                <ActionButton className="icon-button hub-card-remove" onClick={() => remove(project.ticket)} title="Remove this project from the hub" aria-label={`Remove ${project.ticket}`}>
                  <XIcon size={16} />
                </ActionButton>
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

export const ProjectPage = ({ ticket }: { ticket: string }) => {
  const { hub, loading, error, add, refresh } = useHub()
  const project = hub?.projects.find((candidate) => candidate.ticket === ticket) ?? null
  const projectMachines = useMachines()
  const [restacking, setRestacking] = useState(false)
  const [runRef, setRunRef] = useState<string | null>(null)
  useEffect(() => {
    document.title = `${ticket} — PR Review`
  }, [ticket])
  const checkingLead = useLeadRedirect(ticket)
  if (checkingLead)
    return (
      <div className="app">
        <HubTopBar crumbs={[{ label: 'Hub', href: '?' }, { label: ticket }]} />
        <Drawer current={{ project: ticket }} />
        <main className="hub-page">
          <div className="empty">Opening {ticket}…</div>
        </main>
      </div>
    )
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
            <ActionButton className="link-button" onClick={() => add(ticket)}>
              Add it
            </ActionButton>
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
              <ProjectTree project={project} />
              <aside className="project-side">
                <ProjectSide project={project} onRestack={() => setRestacking(true)} />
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
