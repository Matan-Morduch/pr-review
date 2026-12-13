import { isFinished } from '../hub/hubFold'

export interface Placed {
  projects: Readonly<Record<string, string>>
  prs: Readonly<Record<string, string>>
  usual: string
}

interface PlacedProject {
  ticket: string
  tickets: readonly { id: string; stateType?: string }[]
  prs: readonly { repo: string; number: number; state: string }[]
}

// Open work by the machine its files are on: features and items first, then the pull requests that live apart from their feature.
export const workOnMachines = (projects: readonly PlacedProject[], items: readonly { machine: string; ticket: string | null; title: string; archived: boolean }[], placed: Placed): Map<string, string[]> => {
  const found = new Map<string, Set<string>>()
  const add = (machine: string, name: string) => found.set(machine, (found.get(machine) ?? new Set<string>()).add(name))
  const open = projects.filter((project) => !isFinished(project))
  for (const project of open) add(placed.projects[project.ticket] ?? placed.usual, project.ticket)
  for (const item of items) if (!item.archived) add(item.machine, item.ticket ?? (item.title || 'an item without a name'))
  for (const project of open)
    for (const pr of project.prs) {
      const own = placed.prs[`${pr.repo}#${pr.number}`.toLowerCase()]
      if (pr.state === 'open' && own && !found.get(own)?.has(project.ticket)) add(own, `#${pr.number}`)
    }
  return new Map([...found].map(([machine, names]) => [machine, [...names]]))
}
