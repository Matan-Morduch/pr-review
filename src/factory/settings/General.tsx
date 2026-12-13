import { changeShared } from '../../lib/settings'
import { Group, Label, Row, Switch } from '../ui/kit'
import { AutopilotSettings } from './AutopilotSettings'
import type { SharedSettings } from './model'
import { QuietRow } from './parts'

export const General = ({ values }: { values: SharedSettings }) => (
  <>
    <AutopilotSettings />
    <Label>Notifications</Label>
    <Group>
      <Row
        title="Mac menu bar"
        detail={values.macNotifications ? 'Only when something enters Blocked on you, bundled, once per subject in 10 min' : 'Off. The menu bar still shows how many are blocked on you.'}
        actions={<Switch on={values.macNotifications} label="Mac menu bar notifications" onChange={(macNotifications) => changeShared((before) => ({ ...before, macNotifications }))} />}
      />
      <QuietRow values={values} />
    </Group>
  </>
)
