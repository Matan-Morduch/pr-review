import type { Named, Places } from '../projectOf'
import type { CostRow } from '../runCost'

export interface ProjectCost {
  project: Named | null
  runs: number
  cost: number
  lastWeek: number
}

const prOf = (ref: string) => {
  const [repo, number] = ref.split('#')
  return { repo, number: Number(number) }
}

// The most expensive first; what belongs to no project comes last.
export const projectCosts = (rows: readonly CostRow[], places: Pick<Places, 'of' | 'ofPr'>): ProjectCost[] => {
  const found = new Map<string, ProjectCost>()
  for (const { pr, ticket, runs, cost, lastWeek } of rows) {
    const { project } = pr !== null ? places.ofPr(prOf(pr)) : ticket !== null ? places.of(ticket) : { project: null }
    const id = project?.id ?? ''
    const known = found.get(id) ?? { project, runs: 0, cost: 0, lastWeek: 0 }
    found.set(id, { ...known, runs: known.runs + runs, cost: known.cost + cost, lastWeek: known.lastWeek + lastWeek })
  }
  return [...found.values()].filter((row) => row.runs > 0).sort((left, right) => Number(left.project === null) - Number(right.project === null) || right.cost - left.cost)
}
