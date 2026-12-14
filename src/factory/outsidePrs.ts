import type { World } from './itemWorld'

// Pull requests that the app's own work opened and that belong to none of your projects. The hub knows nothing of them.

export type PrStateName = 'open' | 'merged' | 'closed'
export interface PrPlaceName {
  repo: string
  number: number
}

export const prStateKey = ({ repo, number }: PrPlaceName): string => `${repo}#${number}`.toLowerCase()

const LINK = /github\.com\/([\w.-]+\/[\w.-]+)\/pull\/(\d+)/
const placeOf = (value: unknown): PrPlaceName[] => {
  const found = typeof value === 'string' ? LINK.exec(value) : null
  return found ? [{ repo: found[1], number: Number(found[2]) }] : []
}

export const outsidePrs = ({ projects, work, improvements, jobs }: Pick<World, 'projects' | 'work' | 'improvements' | 'jobs'>): PrPlaceName[] => {
  const known = new Set(projects.flatMap((project) => [...project.prs, ...project.teamPrs].map(prStateKey)))
  const named = [
    ...work.filter((item) => !item.archived).flatMap((item) => [...placeOf(item.task?.report?.prUrl), ...placeOf(item.fix?.pr)]),
    ...Object.values(improvements).flatMap((items) => items.flatMap((item) => placeOf(item.prUrl))),
    ...jobs.flatMap((job) => placeOf(job.result?.prUrl)),
  ]
  return [...new Map(named.filter((place) => !known.has(prStateKey(place))).map((place) => [prStateKey(place), place])).values()]
}

export const stateOfPr = (world: Pick<World, 'projects' | 'prStates'>, number: number): PrStateName | null =>
  world.projects.flatMap((project) => project.prs).find((pr) => pr.number === number)?.state ?? Object.entries(world.prStates ?? {}).find(([key]) => key.endsWith(`#${number}`))?.[1] ?? null
