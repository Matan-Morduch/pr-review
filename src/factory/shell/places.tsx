import { GearIcon, InboxIcon, PulseIcon, TasklistIcon } from '@primer/octicons-react'
import type { ReactNode } from 'react'
import type { Place } from './routes'

// The four places, as the sidebar and the drawer of the PR page show them.
export const PLACE_NAMES: Record<Place, string> = { inbox: 'Inbox', work: 'Work', activity: 'Activity', settings: 'Settings' }
export const PLACE_ICONS: Record<Place, ReactNode> = { inbox: <InboxIcon />, work: <TasklistIcon />, activity: <PulseIcon />, settings: <GearIcon /> }
export const PLACES = Object.keys(PLACE_NAMES) as Place[]
