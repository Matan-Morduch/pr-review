import { startableSlices } from './itemWork'
import { sliceWord } from '../lib/prTitle'
import { titleOf, type WorkItem } from '../work/work'
import { type Candidate, STANDALONE } from './autopilotWork'

// A build of a ticket no tracked project lists is asked about with the bugs without a feature, so its question has a page.
export const buildProjectOf = (ticket: string | null, tracked: ReadonlySet<string>): string => (ticket && tracked.has(ticket) ? ticket : STANDALONE)

const list = (slices: readonly string[]) => {
  const ids = slices.map(sliceWord)
  return ids.length > 1 ? `${ids.slice(0, -1).join(', ')} and ${ids.at(-1)}` : (ids[0] ?? '')
}

export const slicesAsk = (item: WorkItem & { running: boolean }, project: string): Candidate | null => {
  const slices = item.running ? [] : startableSlices(item)
  if (slices.length === 0) return null
  const opened = [...new Set(item.slices.filter((slice) => slices.includes(slice.id)).flatMap((slice) => slice.dependsOn))].filter((id) => item.buildMarks?.[id]?.pr != null)
  const title = opened.length > 0 ? `${list(opened)} opened ${opened.length === 1 ? 'its draft PR' : 'their draft PRs'}. Start ${list(slices)}?` : `Start ${list(slices)} again? No machine had room for ${slices.length === 1 ? 'it' : 'them'}`
  return { key: `slices:${item.id}:${slices.join(',')}`, action: 'next-slices', project, subject: item.id, title, why: titleOf(item), doing: { type: 'slices', work: item.id, slices }, countsAsRun: false }
}
