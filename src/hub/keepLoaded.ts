import type { Hub } from './hub'

const failedEmpty = (project: Hub['projects'][number]) => project.error !== null && project.prs.length === 0

export const keepLoadedProjects = (previous: Hub | null, next: Hub): Hub => {
  if (!previous) return next
  const before = new Map(previous.projects.map((project) => [project.ticket, project]))
  let kept = false
  const projects = next.projects.map((project) => {
    const loaded = before.get(project.ticket)
    if (!failedEmpty(project) || !loaded || loaded.prs.length === 0) return project
    kept = true
    const reason = project.error ?? ''
    return { ...loaded, error: `Could not refresh, showing the PRs as last loaded. ${reason}`.trim() }
  })
  return kept ? { ...next, projects, viewer: next.viewer || previous.viewer, syncedAt: previous.syncedAt } : next
}
