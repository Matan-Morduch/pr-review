import { useEffect, useState } from 'react'
import { call, useResource } from '../factory/shell/api'
import { Btn, Group, Label, Row } from '../factory/ui/kit'
import { Field, saveOr } from '../factory/settings/parts'
import type { DeployView } from './deployState'

// Where `yarn lifecycle deploy` runs: one machine from Settings › Machines and its anchor-deployment checkout on branch production.
export const DeploySettings = () => {
  const deploy = useResource<DeployView>('/deploy', 60_000)
  const saved = deploy.data?.settings
  const [machine, setMachine] = useState('')
  const [folder, setFolder] = useState('')
  useEffect(() => {
    if (!saved) return
    setMachine(saved.machine)
    setFolder(saved.path)
  }, [saved?.machine, saved?.path])
  if (!deploy.data || !saved) return null
  const names = deploy.data.machines.includes(saved.machine) ? deploy.data.machines : [saved.machine, ...deploy.data.machines]
  const changed = machine !== saved.machine || folder !== saved.path
  const save = () => saveOr(call('/deploy/settings', { machine, path: folder }, 'PUT').then(deploy.reload))
  return (
    <>
      <Label>Deploy to production</Label>
      <Group>
        <Row title="Deploy machine" detail="The Deploy page runs its dry runs and deploys there, over ssh. If it is offline, the page says so and its buttons wait." />
      </Group>
      <div className="sf-card sf-form">
        <Field label="Deploy machine" note={deploy.data.machines.includes(machine) ? undefined : 'Not one of your machines (Settings › Machines).'}>
          <select aria-label="Deploy machine" value={machine} onChange={(event) => setMachine(event.target.value)}>
            {names.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="anchor-deployment checkout on that machine" note="Must be on branch production with no uncommitted changes; mono must sit next to it, at ../mono.">
          <input aria-label="anchor-deployment checkout" spellCheck={false} value={folder} onChange={(event) => setFolder(event.target.value)} />
        </Field>
        <div className="sf-right">
          <Btn look="primary" disabled={!changed} onClick={save} busyText="Saving…">
            Save
          </Btn>
        </div>
      </div>
    </>
  )
}
