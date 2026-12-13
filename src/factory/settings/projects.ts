import type { DeskArea } from '../../hub/desk'

export interface ProjectRow {
  ticket: string
  title: string
  openPrs: number
  // Null until the first one is chosen: it works on the default machine then.
  machine: string | null
  slackChannel: string | null
  fullstack: string | null
  area: DeskArea | null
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
