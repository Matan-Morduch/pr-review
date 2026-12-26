import { changeShared } from '../../lib/settings'
import { Group, Label, Row, Switch } from '../ui/kit'
import type { SharedSettings } from './model'

export const MacMenuBar = ({ values }: { values: SharedSettings }) => (
  <>
    <Label>Notifications</Label>
    <Group>
      <Row
        title="Mac menu bar"
        detail={values.macNotifications ? 'On: you hear when something new needs you, at most once in 10 minutes for the same thing' : 'Off. The menu bar still shows how many things need you.'}
        actions={<Switch on={values.macNotifications} label="Mac menu bar notifications" onChange={(macNotifications) => changeShared((before) => ({ ...before, macNotifications }))} />}
      />
    </Group>
  </>
)
