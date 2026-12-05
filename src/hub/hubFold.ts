import type { HubProject } from './hub'

export const FINISHED_OPEN = 'pr-review.hub-finished-open'

export const isFinished = (project: Pick<HubProject, 'prs'>) => project.prs.length > 0 && project.prs.every((pr) => pr.state !== 'open')

export const splitProjects = <T extends Pick<HubProject, 'prs'>>(projects: readonly T[]) => ({
  active: projects.filter((project) => !isFinished(project)),
  finished: projects.filter(isFinished),
})
