import type { ComponentType } from 'react'
import { AutopilotLevel, MessageHours, OwnLevels } from './AutopilotSettings'
import { Device } from './Device'
import { HowToUse } from './HowToUse'
import { Integrations } from './Integrations'
import { Keyboard } from './Keyboard'
import { Machines } from './Machines'
import { MacMenuBar } from './MacMenuBar'
import type { SharedSettings } from './model'
import type { PartId } from './place'
import { Review } from './Review'
import { SetupAgain } from '../setup/SetupAgain'
import { SlackAlerts } from './SlackAlerts'

export interface SettingsPart {
  part: ComponentType<{ values: SharedSettings }>
  // Saved in this browser, so it does not wait for the question which settings to use.
  own?: true
}

// Which page a part stands on is in place.ts.
export const PARTS: Record<PartId, SettingsPart> = {
  general: { part: AutopilotLevel },
  messages: { part: MessageHours },
  'own-levels': { part: OwnLevels },
  integrations: { part: Integrations },
  slack: { part: SlackAlerts },
  machines: { part: Machines },
  folding: { part: Review },
  device: { part: Device, own: true },
  'menu-bar': { part: MacMenuBar },
  keyboard: { part: Keyboard },
  'how-to-use': { part: HowToUse },
  setup: { part: SetupAgain },
}
