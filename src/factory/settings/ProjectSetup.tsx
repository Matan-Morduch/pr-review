import { useState } from 'react'
import { fetchPeople } from '../../api'
import { AREA_LABEL, type DeskArea, isDeskArea } from '../../hub/desk'
import { ABOUT_PRIORITY, PRIORITIES, PRIORITY_NAME, type Priority } from '../../hub/priority'
import { refreshHub } from '../../hub/useHub'
import { useMachines } from '../../lib/machines'
import { personName } from '../handOver'
import { call, useResource } from '../shell/api'
import { placeLink } from '../shell/routes'
import { go } from '../shell/Shell'
import { Btn, Group, Label, Problem, Row, Segmented, showToast, Trouble } from '../ui/kit'
import { Field, FormSheet, saveOr, useLoaded } from './parts'
import { changedChannelsOf, channelsDraft, ProjectChannels } from './ProjectChannels'
import type { ProjectRow, ProjectsView } from './projects'

const VIEW = '/settings/projects'
const at = (ticket: string) => `${VIEW}?ticket=${encodeURIComponent(ticket)}`

interface SheetProps {
  project: ProjectRow
  save: (changed: Record<string, unknown>) => Promise<unknown>
  onClose: () => void
}

const MachineSheet = ({ project, save, onClose }: SheetProps) => {
  const machines = useMachines()
  const [machine, setMachine] = useState('')
  return (
    <FormSheet title={`Machine of ${project.title || project.ticket}`} canSave={machine !== ''} onSave={() => save({ machine })} onClose={onClose}>
      <Field label="Machine" note="You choose it once. Claude’s conversations and the folder of the project stay there.">
        <select value={machine} onChange={(event) => setMachine(event.target.value)}>
          <option value="">{machines.nameOf(null)} (the default)</option>
          {machines.machines.map((one) => (
            <option key={one.id} value={one.id}>
              {one.name}
            </option>
          ))}
        </select>
      </Field>
    </FormSheet>
  )
}

const SlackSheet = ({ project, save, onClose }: SheetProps) => {
  const [draft, setDraft] = useState(() => channelsDraft(project))
  return (
    <FormSheet title={`Slack channels of ${project.title || project.ticket}`} onSave={async () => save(changedChannelsOf(draft, project))} onClose={onClose}>
      <ProjectChannels ticket={project.ticket} draft={draft} setDraft={setDraft} />
    </FormSheet>
  )
}

const TeammateSheet = ({ project, save, onClose }: SheetProps) => {
  const people = useLoaded(fetchPeople)
  const [fullstack, setFullstack] = useState(project.fullstack ?? '')
  return (
    <FormSheet title="Who gets the frontend bugs?" onSave={() => save({ fullstack })} onClose={onClose}>
      <Field label="Teammate" note={people.error ?? 'Claude assigns the bug to this person in Linear and tells them in Slack. Leave it empty for nobody.'}>
        <input list="sf-people" value={fullstack} placeholder="Name as in Linear" spellCheck={false} onChange={(event) => setFullstack(event.target.value)} />
      </Field>
      <datalist id="sf-people">
        {(people.data?.people ?? []).map((name) => (
          <option key={name} value={name} />
        ))}
      </datalist>
    </FormSheet>
  )
}

const AreaSheet = ({ project, save, onClose }: SheetProps) => {
  const [area, setArea] = useState<DeskArea | ''>(project.area ?? '')
  return (
    <FormSheet title="Tag of this project" onSave={() => save({ area: area || null })} onClose={onClose}>
      <Field label="Tag" note="Automatic looks at where the work of the project came from.">
        <select value={area} onChange={(event) => setArea(isDeskArea(event.target.value) ? event.target.value : '')}>
          <option value="">Automatic</option>
          {(Object.keys(AREA_LABEL) as DeskArea[]).map((one) => (
            <option key={one} value={one}>
              {AREA_LABEL[one]}
            </option>
          ))}
        </select>
      </Field>
    </FormSheet>
  )
}

const SHEETS = { machine: MachineSheet, slack: SlackSheet, teammate: TeammateSheet, area: AreaSheet }

export const restoreProject = async (ticket: string): Promise<void> => {
  if (await saveOr(call(`${VIEW}/restore`, { ticket }))) await refreshHub(false)
}

const slackText = ({ readChannels, slackChannel }: ProjectRow): string =>
  readChannels.length === 0 && !slackChannel ? 'None yet' : [`Claude reads ${readChannels.join(', ') || 'no channel'}`, slackChannel ? `asks product in ${slackChannel}` : 'has no channel to ask product'].join(' and ')

// Shown as chosen at once; when it could not be saved the old level is back, with the reason.
const PriorityRow = ({ project, reload }: { project: ProjectRow; reload: () => Promise<unknown> }) => {
  const [chosen, setChosen] = useState<Priority | null>(null)
  const [error, setError] = useState<string | null>(null)
  const level = chosen ?? project.priority
  const choose = async (priority: Priority) => {
    if (chosen !== null || priority === level) return
    setChosen(priority)
    setError(null)
    try {
      await call(at(project.ticket), { priority }, 'PUT')
      await reload()
    } catch (failure) {
      setError(`The priority was not saved: ${failure instanceof Error ? failure.message : String(failure)}`)
    } finally {
      setChosen(null)
    }
  }
  return (
    <Row
      id="priority"
      title="Priority"
      detail={
        <>
          <div>{ABOUT_PRIORITY[level]}</div>
          <div>Works at once, also for sessions that already run. Nothing restarts.</div>
          <Problem>{error}</Problem>
        </>
      }
      actions={<Segmented label="Priority of this project" value={level} onChange={(next) => void choose(next)} choices={PRIORITIES.map((value) => ({ value, label: PRIORITY_NAME[value], disabled: chosen !== null && value !== level }))} />}
    />
  )
}

// What a project needs to know once, on its own page.
export const ProjectSetup = ({ ticket }: { ticket: string }) => {
  const { data, error, reload } = useResource<ProjectsView>(VIEW)
  const machines = useMachines()
  const [open, setOpen] = useState<keyof typeof SHEETS | null>(null)
  const project = data?.projects.find((one) => one.ticket === ticket)
  if (!project) return error ? <Trouble title="The project setup could not be read." error={error} /> : null
  const save = async (changed: Record<string, unknown>) => {
    if (Object.keys(changed).length > 0) await call(at(ticket), changed, 'PUT')
    await Promise.all([reload(), refreshHub(false)])
  }
  const archive = async () => {
    if (!(await saveOr(call(`${VIEW}/archive`, { ticket })))) return
    showToast(`Archived ${project.title || ticket}. It is in Work, under Archived.`, { label: 'Undo', run: () => restoreProject(ticket) })
    go(placeLink('work'))
    await refreshHub(false)
  }
  const change = (what: keyof typeof SHEETS, label: string, about: string) => (
    <Btn onClick={() => setOpen(what)} aria-label={`${label} ${about}`}>
      {label}
    </Btn>
  )
  const Sheet = open && SHEETS[open]
  return (
    <section className="sf-block" aria-label="Project setup">
      <Label>Project setup</Label>
      <Group label="Project setup">
        <PriorityRow key={ticket} project={project} reload={reload} />
        <Row title="Machine" detail={project.machine ? `${machines.nameOf(project.machine)}. It stays this one: Claude’s conversations and the folder of the project are there.` : `${machines.nameOf(null)}, the default`} actions={!project.machine && change('machine', 'Choose', 'the machine')} />
        <Row title="Slack channels" detail={slackText(project)} actions={change('slack', project.readChannels.length > 0 || project.slackChannel ? 'Change' : 'Choose', 'the Slack channels')} />
        <Row title="Frontend bugs go to" detail={project.fullstack ? personName(project.fullstack) : 'Nobody yet'} actions={change('teammate', project.fullstack ? 'Change' : 'Choose', 'who gets the frontend bugs')} />
        <Row title="Tag" detail={project.area ? AREA_LABEL[project.area] : 'Automatic'} actions={change('area', 'Change', 'the tag')} />
        <Row
          title="Archive this project"
          detail="It leaves Work and the sidebar. You can put it back any time."
          actions={
            <Btn onClick={archive} busyText="Archiving…" aria-label={`Archive the project ${ticket}`}>
              Archive
            </Btn>
          }
        />
      </Group>
      {Sheet && <Sheet project={project} save={save} onClose={() => setOpen(null)} />}
    </section>
  )
}
