import type { Places } from '../factory/projectOf'

export interface OpenPr {
  repo: string
  number: number
  title: string
  url: string
  draft: boolean
  updatedAt: string
}

export const openPrsOf = (found: readonly { repository: { nameWithOwner: string }; number: number; title: string; url: string; isDraft: boolean; updatedAt: string }[]): OpenPr[] =>
  found.map((pr) => ({ repo: pr.repository.nameWithOwner, number: pr.number, title: pr.title, url: pr.url, draft: pr.isDraft, updatedAt: pr.updatedAt }))

export interface OpenPrGroup {
  ticket: string
  title: string
  prs: OpenPr[]
}

// Under the project each PR really belongs to, also one you do not track. The project you worked on last comes first; PRs that name no ticket are last.
export const groupByProject = (prs: readonly OpenPr[], places: Pick<Places, 'ofPr'>): OpenPrGroup[] => {
  const groups = new Map<string, OpenPrGroup>()
  for (const pr of [...prs].sort((left, right) => right.updatedAt.localeCompare(left.updatedAt))) {
    const { project } = places.ofPr(pr)
    const key = project?.id ?? ''
    const group = groups.get(key) ?? { ticket: key, title: project?.name ?? '', prs: [] }
    groups.set(key, { ...group, prs: [...group.prs, pr] })
  }
  return [...groups.values()].sort((left, right) => Number(left.ticket === '') - Number(right.ticket === ''))
}
