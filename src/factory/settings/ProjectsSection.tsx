import { NamedTicket } from '../ui/ProjectPath'
import { AutopilotHead } from '../AutopilotHead'
import { useEffect, useState } from 'react'
import { fetchPeople, fetchSlackChannels, loadSlackChannels } from '../../api'
import { AREA_LABEL, type DeskArea, isDeskArea } from '../../hub/desk'
import { refreshHub } from '../../hub/useHub'
import { useMachines } from '../../lib/machines'
import { timeAgo } from '../../lib/time'
import { call, useResource } from '../shell/api'
import { itemLink } from '../shell/routes'
import { Btn, Empty, Group, Label, Loading, Pill, Row, showToast, Trouble } from '../ui/kit'
import { Field, FormSheet, messageOf, saveOr, useLoaded } from './parts'
import { personName } from '../handOver'
import { type ProjectRow, type ProjectsView, shownProjects } from './projects'
import { searchWith } from '../activity/parts'

const FILTER_FROM = 8
const TICKET = /^[A-Z][A-Z0-9]{0,9}-\d{1,7}$/
const at = (ticket: string) => `/settings/projects?ticket=${encodeURIComponent(ticket)}`

const EditProject = ({ project, onSaved, onClose }: { project: ProjectRow; onSaved: (view: ProjectsView) => void; onClose: () => void }) => {
  const machines = useMachines()
  const people = useLoaded(fetchPeople)
  const channels = useLoaded(fetchSlackChannels)
  const [draft, setDraft] = useState({ machine: project.machine ?? '', slackChannel: project.slackChannel ?? '', fullstack: project.fullstack ?? '', area: project.area ?? ('' as DeskArea | '') })
  const reading = channels.data?.loading === true
  useEffect(() => {
    if (!reading) return
    const timer = window.setInterval(() => void fetchSlackChannels().then(channels.setData, () => undefined), 5000)
    return () => window.clearInterval(timer)
  }, [reading, channels.setData])
  const save = async () => {
    const changed = {
      ...(draft.machine !== (project.machine ?? '') ? { machine: draft.machine } : {}),
      ...(draft.slackChannel !== (project.slackChannel ?? '') ? { slackChannel: draft.slackChannel } : {}),
      ...(draft.fullstack !== (project.fullstack ?? '') ? { fullstack: draft.fullstack } : {}),
      ...(draft.area !== (project.area ?? '') ? { area: draft.area || null } : {}),
    }
    if (Object.keys(changed).length > 0) onSaved(await call<ProjectsView>(at(project.ticket), changed, 'PUT'))
  }
  return (
    <FormSheet title={`${project.title} (${project.ticket})`} onSave={save} onClose={onClose}>
      <Field label="Machine" note={project.machine ? 'It stays: its Claude sessions and its checkout live there.' : 'Once chosen it stays, because its Claude sessions and its checkout live there.'}>
        <select value={draft.machine} disabled={project.machine !== null} onChange={(event) => setDraft({ ...draft, machine: event.target.value })}>
          {project.machine === null && <option value="">{machines.nameOf(null)} (the default)</option>}
          {machines.machines.map((machine) => (
            <option key={machine.id} value={machine.id}>
              {machine.name}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Slack channel" note={channels.data?.error ?? (reading ? 'Claude is reading the channel list from Slack, about a minute…' : 'Where the project is discussed: spec checks, requests and questions use it.')}>
        <input list="sf-channels" value={draft.slackChannel} placeholder="#channel-name" spellCheck={false} onChange={(event) => setDraft({ ...draft, slackChannel: event.target.value })} />
      </Field>
      <datalist id="sf-channels">
        {(channels.data?.channels ?? []).map((name) => (
          <option key={name} value={name} />
        ))}
      </datalist>
      <div>
        <Btn look="ghost" disabled={reading} onClick={() => loadSlackChannels(project.ticket).then(channels.setData, (failure: unknown) => showToast(messageOf(failure)))}>
          {(channels.data?.channels.length ?? 0) > 0 ? 'Read the channel list again' : 'Read the channel list'}
        </Btn>
      </div>
      <Field label="Fullstack developer" note="Frontend bugs are handed to this person: assigned in Linear and told in Slack.">
        <input list="sf-people" value={draft.fullstack} placeholder="Name as in Linear" spellCheck={false} onChange={(event) => setDraft({ ...draft, fullstack: event.target.value })} />
      </Field>
      <datalist id="sf-people">
        {(people.data?.people ?? []).map((name) => (
          <option key={name} value={name} />
        ))}
      </datalist>
      <Field label="Area tag" note="Automatic looks at where its work came from.">
        <select value={draft.area} onChange={(event) => setDraft({ ...draft, area: isDeskArea(event.target.value) ? event.target.value : '' })}>
          <option value="">Automatic</option>
          {(Object.keys(AREA_LABEL) as DeskArea[]).map((area) => (
            <option key={area} value={area}>
              {AREA_LABEL[area]}
            </option>
          ))}
        </select>
      </Field>
    </FormSheet>
  )
}

const AddProject = ({ onAdded, onClose }: { onAdded: () => Promise<void>; onClose: () => void }) => {
  const machines = useMachines()
  const [ticket, setTicket] = useState('')
  const [machine, setMachine] = useState('')
  const id = ticket.trim().toUpperCase()
  return (
    <FormSheet
      title="Add a project"
      saveText="Add"
      canSave={TICKET.test(id)}
      onSave={async () => {
        await call('/hub/projects', { ticket: id })
        await onAdded()
        if (machine) await saveOr(call(at(id), { machine }, 'PUT'))
        await onAdded()
      }}
      onClose={onClose}
    >
      <Field label="Ticket" note="The parent ticket in Linear. Its sub-tickets and your PRs are found by themselves.">
        <input autoFocus value={ticket} placeholder="ANCR-1234" spellCheck={false} onChange={(event) => setTicket(event.target.value)} />
      </Field>
      <Field label="Machine">
        <select value={machine} onChange={(event) => setMachine(event.target.value)}>
          <option value="">{machines.nameOf(null)} (the default)</option>
          {machines.machines
            .filter((one) => !one.builtIn)
            .map((one) => (
              <option key={one.id} value={one.id}>
                {one.name}
              </option>
            ))}
        </select>
      </Field>
    </FormSheet>
  )
}

export const Projects = () => {
  const view = useResource<ProjectsView>('/settings/projects')
  const machines = useMachines()
  const [editing, setEditing] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  const [words, setWords] = useState(() => new URLSearchParams(window.location.search).get('of') ?? '')
  const { data } = view
  const shown = data ? shownProjects(data.projects, words) : []
  const refresh = async () => {
    await Promise.all([view.reload(), refreshHub(false)])
  }
  const restore = async (ticket: string) => {
    if (await saveOr(call('/settings/projects/restore', { ticket }))) await refresh()
  }
  const archive = async (project: ProjectRow) => {
    if (!(await saveOr(call('/settings/projects/archive', { ticket: project.ticket })))) return
    showToast(`Archived ${project.title} (${project.ticket}).`, { label: 'Undo', run: () => restore(project.ticket) })
    await refresh()
  }
  const detail = (project: ProjectRow) =>
    [`Machine ${machines.nameOf(project.machine)}`, project.slackChannel ? `Slack ${project.slackChannel}` : 'no Slack channel', project.fullstack ? `fullstack developer ${personName(project.fullstack)}` : 'no fullstack developer', project.area ? `tag ${AREA_LABEL[project.area]}` : null].filter(Boolean).join(' · ')
  const edited = data?.projects.find((project) => project.ticket === editing)
  return (
    <>
      <div className="sf-line">
        <Label>{data && words.trim() ? `Projects · ${shown.length} of ${data.projects.length}` : 'Projects'}</Label>
        <div className="sf-right">
          {data && data.projects.length > FILTER_FROM && (
            <input
              type="search"
              value={words}
              placeholder="Name, id, channel or machine"
              aria-label="Filter the projects"
              onChange={(event) => {
                setWords(event.target.value)
                window.history.replaceState(window.history.state, '', searchWith({ of: event.target.value.trim() }))
              }}
            />
          )}
          <Btn onClick={() => setAdding(true)}>Add a project</Btn>
        </div>
      </div>
      {!data && (view.error ? <Trouble title="The projects could not be read." error={view.error} /> : <Loading />)}
      {data && data.projects.length === 0 && <Empty title="No projects yet">Add the Linear ticket you work on. Its PRs and sub-tickets show up by themselves.</Empty>}
      {data && data.projects.length > 0 && shown.length === 0 && <Empty title={`No project matches "${words.trim()}"`}>Archived ones are listed below.</Empty>}
      {shown.length > 0 && (
        <Group lines label="Projects">
          {shown.map((project) => (
            <Row
              key={project.ticket}
              id={project.ticket}
              tone={project.openPrs > 0 ? 'moving' : 'waiting'}
              title={<NamedTicket id={project.ticket} name={project.title === project.ticket ? '' : project.title} />}
              href={itemLink(`feature:${project.ticket}`)}
              detail={detail(project)}
              actions={
                <>
                  <AutopilotHead project={project.ticket} withSwitch={false} />
                  <Btn look="ghost" onClick={() => setEditing(project.ticket)} aria-label={`Edit ${project.ticket}`}>
                    Edit
                  </Btn>
                  <Btn onClick={() => archive(project)} aria-label={`Archive ${project.ticket}`}>
                    Archive
                  </Btn>
                </>
              }
            />
          ))}
        </Group>
      )}
      {data && data.archived.length > 0 && (
        <>
          <Label>Archived</Label>
          <Group lines label="Archived projects">
            {data.archived.map((project) => (
              <Row
                key={project.ticket}
                id={project.ticket}
                tone="waiting"
                title={<NamedTicket id={project.ticket} name={project.title === project.ticket ? '' : project.title} />}
                pill={<Pill>Archived</Pill>}
                detail={`Archived ${timeAgo(project.archivedAt).replace(/^now$/, 'just now')} · gone from Work and Pinned, kept here`}
                actions={
                  <Btn look="ghost" onClick={() => restore(project.ticket)} aria-label={`Put ${project.ticket} back`}>
                    Put back
                  </Btn>
                }
              />
            ))}
          </Group>
        </>
      )}
      <p className="sf-card sf-muted">Each project sets the machine its runs use, the Slack channel for its threads, and the fullstack developer frontend bugs are handed to.</p>
      {edited && (
        <EditProject
          project={edited}
          onSaved={() => void refresh()}
          onClose={() => setEditing(null)}
        />
      )}
      {adding && <AddProject onAdded={refresh} onClose={() => setAdding(false)} />}
    </>
  )
}
