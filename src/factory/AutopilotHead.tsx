import { usePlaces } from './usePlaces'
import { useState } from 'react'
import { chipLabel } from './autopilotLevels'
import { type AutopilotStatus, AutopilotTable } from './AutopilotTable'
import { useResource } from './shell/api'
import { Btn, Sheet } from './ui/kit'

// The one line about Autopilot on a project: its level. It opens the choice, where a preview comes before the save.
export const AutopilotHead = ({ project }: { project: string }) => {
  const places = usePlaces()
  const { data, reload } = useResource<AutopilotStatus>(`/autopilot?project=${encodeURIComponent(project)}`)
  const [open, setOpen] = useState(false)
  const policy = data?.project
  if (!policy) return null
  const label = chipLabel(policy, Boolean(data.paused))
  return (
    <span className="apt-chip">
      <Btn look="ghost" aria-label={`Autopilot of ${project}: ${policy.header}`} title={label.tip} onClick={() => setOpen(true)}>
        {label.text}
      </Btn>
      {open && <AutopilotSheet place={project} name={places.nameOf(project) || project} onChanged={reload} onClose={() => setOpen(false)} />}
    </span>
  )
}

export const AutopilotSheet = ({ place, name, onChanged, onClose }: { place: string; name: string; onChanged: () => unknown; onClose: () => void }) => (
  <Sheet title={`Autopilot of ${name}`} wide onClose={onClose} actions={<Btn onClick={onClose}>Done</Btn>}>
    <AutopilotTable place={place} titled={false} onChanged={onChanged} />
  </Sheet>
)
