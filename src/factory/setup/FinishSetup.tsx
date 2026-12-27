import type { SetupView } from '../../../server/setup'
import { call, useResource } from '../shell/api'
import { placeLink, setupLink } from '../shell/routes'
import { Btn, Group, Label, LinkBtn } from '../ui/kit'
import { SetupRow } from './parts'
import './setup.css'

// On Work of an installed copy: what the setup left open, until you hide it.
export const FinishSetup = () => {
  const { data, reload } = useResource<SetupView>('/setup')
  if (!data || data.toDo.length === 0) return null
  return (
    <>
      <Label>Finish setting up</Label>
      <Group label="Finish setting up">
        {data.toDo.map((row) => (
          <SetupRow key={row.id} name={row.title} text={row.text} end={<LinkBtn href={row.step ? setupLink(row.step) : placeLink('settings', { section: 'how-to-use' })}>{row.button}</LinkBtn>} />
        ))}
      </Group>
      <div>
        <Btn look="ghost" onClick={() => call('/setup', { hide: true }, 'PUT').then(reload)}>
          Hide this list
        </Btn>
      </div>
    </>
  )
}
