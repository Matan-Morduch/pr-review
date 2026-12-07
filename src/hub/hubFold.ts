import type { HubProject } from './hub'

export const FINISHED_OPEN = 'pr-review.hub-finished-open'

type Finishable = Pick<HubProject, 'ticket' | 'tickets'>

export const isFinished = (project: Finishable) => project.tickets.find((ticket) => ticket.id === project.ticket)?.stateType === 'completed'

export const splitProjects = <T extends Finishable>(projects: readonly T[]) => ({
  active: projects.filter((project) => !isFinished(project)),
  finished: projects.filter(isFinished),
})

export const drawerProjects = <T extends Finishable>(projects: readonly T[], viewing: string | null): T[] => projects.filter((project) => project.ticket === viewing || !isFinished(project))
