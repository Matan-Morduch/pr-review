import { GearIcon, InboxIcon, PulseIcon, RocketIcon, TasklistIcon } from '@primer/octicons-react'
import type { ReactNode } from 'react'
import type { Place } from './routes'

// The places, as the sidebar and the drawer of the PR page show them.
export const PLACE_NAMES: Record<Place, string> = { inbox: 'Inbox', work: 'Work', activity: 'Activity', deploy: 'Deploy', settings: 'Settings' }
export const PLACE_ICONS: Record<Place, ReactNode> = { inbox: <InboxIcon />, work: <TasklistIcon />, activity: <PulseIcon />, deploy: <RocketIcon />, settings: <GearIcon /> }
export const PLACES = Object.keys(PLACE_NAMES) as Place[]
