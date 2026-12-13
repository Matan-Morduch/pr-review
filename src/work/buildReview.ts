import { type BuildPr, buildRows, mergeMarks, type SliceMark, startedMarks } from './buildProgress'
import type { WorkItem } from './work'

type Building = Pick<WorkItem, 'kind' | 'stage' | 'archived' | 'launch' | 'slices' | 'buildMarks'>

export const isHerdrBuild = (item: Building): boolean => item.kind === 'ticket' && item.stage === 'build' && !item.archived && item.launch?.mode === 'herdr' && !item.launch.reviewReached && item.slices.length > 0

const marksOf = (item: Building) => mergeMarks(startedMarks(item.launch?.started ?? []), item.buildMarks ?? {})

export const slicesWithoutPr = (item: Building, prs: readonly BuildPr[]): string[] =>
  buildRows(item.slices, marksOf(item), prs, false)
    .filter((row) => row.pr === null && item.buildMarks?.[row.slice.id]?.pr == null)
    .map((row) => row.slice.id)

export const prMarks = (item: Building, prs: readonly BuildPr[]): Record<string, SliceMark> =>
  Object.fromEntries(
    buildRows(item.slices, marksOf(item), prs, false).flatMap((row) =>
      row.pr && row.state !== 'blocked' && (item.buildMarks?.[row.slice.id]?.state !== 'done' || item.buildMarks[row.slice.id].pr === null) ? [[row.slice.id, { state: 'done' as const, pr: row.pr.number, note: 'pull request opened by its session' }]] : [],
    ),
  )

export const reviewableBuild = <T extends Building>(item: T, found: Record<string, SliceMark>): T => {
  if (!isHerdrBuild(item)) return item
  const buildMarks = mergeMarks(item.buildMarks ?? {}, found)
  const ready = item.slices.every((slice) => buildMarks[slice.id]?.state === 'done' && buildMarks[slice.id]?.pr != null)
  return ready && item.launch ? { ...item, buildMarks, stage: 'review', launch: { ...item.launch, reviewReached: true } } : { ...item, buildMarks }
}
