import type { DeskArea } from '../../hub/desk'

export interface ProjectRow {
  ticket: string
  title: string
  openPrs: number
  // Null until the first one is chosen: it works on the default machine then.
  machine: string | null
  slackChannel: string | null
  readChannels: string[]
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

// At 40 projects the ones with open PRs come first, and a few words find any other.
export const shownProjects = (projects: readonly ProjectRow[], words: string): ProjectRow[] => {
  const wanted = words.trim().toLowerCase().split(/\s+/).filter(Boolean)
  const textOf = (one: ProjectRow) => [one.title, one.ticket, one.slackChannel, ...one.readChannels, one.fullstack, one.machine].filter(Boolean).join(' ').toLowerCase()
  return projects
    .filter((one) => wanted.every((word) => textOf(one).includes(word)))
    .sort((a, b) => Number(b.openPrs > 0) - Number(a.openPrs > 0) || a.title.localeCompare(b.title))
}
