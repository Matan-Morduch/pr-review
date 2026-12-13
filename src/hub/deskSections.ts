import { type DeskArea, type DeskItem, inAreaOrder, type ProjectAreas, shownAreaOf } from './desk'

export type DeskFilter = 'you' | 'all'

export type DeskSectionId = 'you' | 'new' | 'working' | 'ignored' | 'later'

export interface DeskBlock {
  project: string
  rows: DeskItem[]
}

export interface DeskSection {
  id: DeskSectionId
  items: DeskItem[]
  blocks: DeskBlock[]
  areaOf: (item: DeskItem) => DeskArea
}

const SECTION_OF: Record<DeskItem['group'], DeskSectionId> = { you: 'you', new: 'new', working: 'working', ignored: 'ignored', parked: 'later' }

const blocksOf = (items: DeskItem[]): DeskBlock[] => {
  const blocks: DeskBlock[] = []
  for (const item of items) {
    const last = blocks[blocks.length - 1]
    if (last && last.project === item.project) last.rows.push(item)
    else blocks.push({ project: item.project, rows: [item] })
  }
  return blocks
}

export const deskSections = (items: DeskItem[], tags: ProjectAreas, filter: DeskFilter): DeskSection[] => {
  const ordered = inAreaOrder(items, tags)
  const areaOf = shownAreaOf(items, tags)
  const ids: DeskSectionId[] = filter === 'you' ? ['you', 'later'] : ['you', 'new', 'working', 'ignored', 'later']
  return ids
    .map((id) => {
      const inSection = ordered.filter((item) => SECTION_OF[item.group] === id)
      return { id, items: inSection, blocks: blocksOf(inSection), areaOf }
    })
    .filter((section) => section.items.length > 0)
}

export const blockId = (section: DeskSectionId, project: string): string => `${section}:${project}`

export const deskOrder = (sections: DeskSection[], laterOpen: boolean, folded: ReadonlySet<string> = new Set()): DeskItem[] =>
  sections
    .filter((section) => section.id !== 'later' || laterOpen)
    .flatMap((section) => section.blocks.filter((block) => !folded.has(blockId(section.id, block.project))).flatMap((block) => block.rows))

const counted = (count: number, one: string, many = one) => (count > 0 ? `${count} ${count === 1 ? one : many}` : '')

export const laterSummary = (items: DeskItem[], waitingProjects: number): string => {
  const parked = items.filter((item) => item.group === 'parked')
  const snoozed = parked.filter((item) => item.snoozed).length
  return [counted(snoozed, 'snoozed'), counted(parked.length - snoozed, 'opened earlier'), counted(waitingProjects, 'project waiting', 'projects waiting')]
    .filter(Boolean)
    .join(' · ')
}
