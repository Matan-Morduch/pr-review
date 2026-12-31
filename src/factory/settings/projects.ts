import type { DeskArea } from '../../hub/desk'
import type { Priority } from '../../hub/priority'

export interface ProjectRow {
  ticket: string
  title: string
  // Null until the first one is chosen: it works on the default machine then.
  machine: string | null
  slackChannel: string | null
  readChannels: string[]
  fullstack: string | null
  area: DeskArea | null
  priority: Priority
}

export interface ArchivedProject {
  ticket: string
  title: string
  archivedAt: string
}

export interface ProjectsView {
  projects: ProjectRow[]
  archived: ArchivedProject[]
}
