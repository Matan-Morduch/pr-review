import type { Places } from '../factory/projectOf'

export interface OpenPr {
  repo: string
  number: number
  title: string
  url: string
  draft: boolean
  updatedAt: string
  base: string
  head: string
}

export const openPrsOf = (found: readonly { repository: { nameWithOwner: string }; number: number; title: string; url: string; isDraft: boolean; updatedAt: string; baseRefName: string; headRefName: string }[]): OpenPr[] =>
  found.map((pr) => ({ repo: pr.repository.nameWithOwner, number: pr.number, title: pr.title, url: pr.url, draft: pr.isDraft, updatedAt: pr.updatedAt, base: pr.baseRefName, head: pr.headRefName }))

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

const parentIn = (pr: OpenPr, prs: readonly OpenPr[]): OpenPr | undefined => prs.find((other) => other !== pr && other.repo === pr.repo && other.head === pr.base)

// Each PR under the one its branch is based on. What stands alone keeps its place.
export const stackedRows = (prs: readonly OpenPr[]): { pr: OpenPr; depth: number }[] => {
  const placed = new Set<OpenPr>()
  const walk = (pr: OpenPr, depth: number): { pr: OpenPr; depth: number }[] => {
    if (placed.has(pr)) return []
    placed.add(pr)
    const children = prs.filter((child) => parentIn(child, prs) === pr).sort((left, right) => left.number - right.number)
    return [{ pr, depth }, ...children.flatMap((child) => walk(child, depth + 1))]
  }
  // Two that point at each other have no first one, so the walk over the roots never reaches them.
  return [...prs.filter((pr) => !parentIn(pr, prs)), ...prs].flatMap((pr) => walk(pr, 0))
}

export const groupLine = (prs: readonly OpenPr[], tones: readonly (string | undefined)[]): string => {
  const stacked = prs.filter((pr) => parentIn(pr, prs) || prs.some((other) => parentIn(other, prs) === pr)).length
  const count = (tone: string) => tones.filter((found) => found === tone).length
  return [`${prs.length} open`, stacked > 0 && `${stacked} stacked`, count('stopped') > 0 && `${count('stopped')} stopped`, count('you') > 0 && `${count('you')} for you`].filter(Boolean).join(' · ')
}
