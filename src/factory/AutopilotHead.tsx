import { usePlaces } from './usePlaces'
import { useState } from 'react'
import { chipLabel, headerText } from './autopilot'
import { changesOf, readDraft, writeDraft } from './autopilotDraft'
import { type AutopilotStatus, AutopilotTable } from './AutopilotTable'
import { useResource } from './shell/api'
import { Btn, Sheet, Switch } from './ui/kit'

// The one line about Autopilot on a project: what it may do, and its switch. Both open the table, where a preview comes before the save.
// `short` leaves the counts to the tooltip, for a page header that has other things on its line.
export const AutopilotHead = ({ project, withSwitch = true, short = false }: { project: string; withSwitch?: boolean; short?: boolean }) => {
  const places = usePlaces()
  const { data, reload } = useResource<AutopilotStatus>(`/autopilot?project=${encodeURIComponent(project)}`)
  const [open, setOpen] = useState(false)
  const policy = data?.project
  if (!policy) return null
  const flip = () => {
    writeDraft(window.localStorage, project, changesOf({ ...readDraft(window.localStorage, project), on: !policy.on }, policy))
    setOpen(true)
  }
  const label = chipLabel(policy, { paused: Boolean(data.paused), short })
  return (
    <span className="apt-chip">
      <Btn look="ghost" aria-label={`Autopilot of ${project}: ${headerText(policy)}`} title={label.tip} onClick={() => setOpen(true)}>
        {label.text}
      </Btn>
      {withSwitch && <Switch on={policy.on} label={`Autopilot of ${project}`} onChange={flip} />}
      {open && (
        <Sheet title={`Autopilot of ${places.nameOf(project) || project}`} wide onClose={() => setOpen(false)} actions={<Btn onClick={() => setOpen(false)}>Done</Btn>}>
          <AutopilotTable project={project} titled={false} onChanged={reload} />
        </Sheet>
      )}
    </span>
  )
}
