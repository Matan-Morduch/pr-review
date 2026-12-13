import { Group, Label } from '../ui/kit'
import type { SharedSettings } from './model'
import { QuietRow } from './parts'

export const InboxSection = ({ values }: { values: SharedSettings }) => (
  <>
    <Label>Notifications</Label>
    <Group>
      <QuietRow values={values} />
    </Group>
  </>
)
