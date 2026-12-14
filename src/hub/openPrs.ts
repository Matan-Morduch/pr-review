import { parsePrRef } from '../lib/prRef'
import type { Places } from '../factory/projectOf'
import { prLink } from './hub'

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

interface ProjectPrs {
  ticket: string
  title: string
  prs: { repo: string; number: number }[]
}

const keyOf = (pr: { repo: string; number: number }) => `${pr.repo.toLowerCase()}#${pr.number}`

export const groupOpenPrs = (prs: OpenPr[], projects: ProjectPrs[]): OpenPrGroup[] => {
  const newest = (list: OpenPr[]) => [...list].sort((left, right) => right.updatedAt.localeCompare(left.updatedAt))
  const placed = new Set<string>()
  const groups = projects.map((project) => {
    const keys = new Set(project.prs.map(keyOf))
    const mine = prs.filter((pr) => keys.has(keyOf(pr)) && !placed.has(keyOf(pr)))
    mine.forEach((pr) => placed.add(keyOf(pr)))
    return { ticket: project.ticket, title: project.title === project.ticket ? '' : project.title, prs: newest(mine) }
  })
  const rest = prs.filter((pr) => !placed.has(keyOf(pr)))
  return [...groups, { ticket: '', title: 'Not in a project', prs: newest(rest) }].filter((group) => group.prs.length > 0)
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

export const appLinkOfPr = (url: string): string | null => {
  const ref = parsePrRef(url, 'anchor-g/mono')
  return ref && /github\.com/.test(url) ? prLink({ repo: `${ref.owner}/${ref.repo}`, number: ref.number }) : null
}
