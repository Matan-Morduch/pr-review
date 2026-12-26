import { useState } from 'react'
import { type AutopilotStatus, AutopilotTable } from '../AutopilotTable'
import { AutopilotSheet } from '../AutopilotHead'
import { levelOf } from '../autopilotLevels'
import { ALL, STANDALONE } from '../autopilotWork'
import { call, useResource } from '../shell/api'
import { Btn, Group, Label, Loading, Row, Trouble } from '../ui/kit'
import { usePlaces } from '../usePlaces'
import { HoursSheet, hoursNote, hoursTitle } from './HoursSheet'
import { FormSheet } from './parts'
import { QaRule } from './QaRule'

const useAutopilot = () => useResource<AutopilotStatus>('/autopilot')

export const AutopilotLevel = () => {
  const { data, reload } = useAutopilot()
  const following = data?.following ?? 0
  return (
    <>
      <Label>How much may Autopilot do?</Label>
      <p className="sf-muted">
        For new projects, and for every project that does not have its own choice below.{following > 0 ? ` ${following === 1 ? '1 project follows' : `${following} projects follow`} it now.` : ''}
      </p>
      <AutopilotTable place={ALL} onChanged={reload} />
    </>
  )
}

export const MessageHours = () => {
  const { data, reload } = useAutopilot()
  const [open, setOpen] = useState(false)
  if (!data) return null
  const listed = levelOf(data.all) === 'custom'
  return (
    <>
      <Label>Messages and tickets</Label>
      <Group label="Messages and tickets">
        <Row
          title={hoursTitle(data.workHours)}
          detail={hoursNote(data.workHours)}
          actions={
            <Btn onClick={() => setOpen(true)} aria-label="Change when messages may go out">
              Change
            </Btn>
          }
        />
        {!listed && <Row title="When the check of a fix passes" why={<QaRule people={data.qaPeople} onSaved={reload} />} />}
      </Group>
      {open && <HoursSheet hours={data.workHours} onSaved={reload} onClose={() => setOpen(false)} />}
    </>
  )
}

const FollowAll = ({ projects, onSaved, onClose }: { projects: number; onSaved: () => unknown; onClose: () => void }) => {
  const preview = useResource<{ text: string }>('/autopilot/follow-preview')
  return (
    <FormSheet title="Use the same choice for every project?" saveText="Use it for every project" canSave={preview.data !== null} onSave={() => call('/autopilot', { followAll: true }, 'PUT').then(onSaved)} onClose={onClose}>
      <p>{projects === 1 ? '1 project has its own choice.' : `${projects} projects have their own choice.`} The choice for all projects replaces it. A Custom list stays saved: choose Custom in that project to get it back.</p>
      {preview.data ? <p>This {preview.data.text}.</p> : preview.error ? <Trouble error={preview.error} /> : <Loading>Checking what this starts…</Loading>}
    </FormSheet>
  )
}

export const OwnLevels = () => {
  const { data, error, reload } = useAutopilot()
  const places = usePlaces()
  const [open, setOpen] = useState<string | null>(null)
  const [following, setFollowing] = useState(false)
  if (!data) return error ? <Trouble title="Autopilot could not be read." error={error} /> : null
  const own = data.own ?? []
  const nameOf = (place: string) => (place === STANDALONE ? 'work without a project' : places.nameOf(place) || place)
  return (
    <>
      {own.length > 0 && (
        <>
          <div className="sf-line">
            <Label>Projects with their own choice</Label>
            <Btn look="ghost" onClick={() => setFollowing(true)}>
              Use the same for every project
            </Btn>
          </div>
          <Group label="Projects with their own choice">
            {own.map(({ project, header }) => (
              <Row
                key={project}
                id={project}
                title={nameOf(project)}
                detail={header}
                actions={
                  <Btn onClick={() => setOpen(project)} aria-label={`Change Autopilot of ${project}`}>
                    Change
                  </Btn>
                }
              />
            ))}
          </Group>
        </>
      )}
      <Label>Work without a project</Label>
      <Group label="Work without a project">
        <Row
          title="Alerts, and bugs and tasks on their own"
          detail={data.standalone.follows ? `Same as all projects: ${data.standalone.header}` : data.standalone.header}
          actions={
            <Btn onClick={() => setOpen(STANDALONE)} aria-label="Change Autopilot of work without a project">
              Change
            </Btn>
          }
        />
      </Group>
      {open && <AutopilotSheet place={open} name={nameOf(open)} onChanged={reload} onClose={() => setOpen(null)} />}
      {following && <FollowAll projects={own.length} onSaved={reload} onClose={() => setFollowing(false)} />}
    </>
  )
}
