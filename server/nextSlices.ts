import { startableSlices } from '../src/factory/itemWork.ts'
import type { WorkItem } from '../src/work/work.ts'
import { unlessPaused } from './autopilot.ts'
import { registerTimer } from './timers.ts'
import { change, listWork, runStep } from './work.ts'

const AGAIN_MS = 30 * 60_000

export interface NextSlicesDeps {
  items: () => Promise<(WorkItem & { running: boolean })[]>
  start: (id: string, slices: string[]) => Promise<unknown>
  clock: () => number
}

export const createNextSlices = ({ items, start, clock }: NextSlicesDeps) => {
  // Each try is a whole run of the lead. While the machines are full, or the run fails, the same slices are asked for again only now and then.
  const tried = new Map<string, { slices: string; at: number }>()
  return async (): Promise<void> => {
    for (const item of await items()) {
      const slices = item.running ? [] : startableSlices(item)
      if (slices.length === 0) continue
      const last = tried.get(item.id)
      if (last?.slices === slices.join() && clock() - last.at < AGAIN_MS) continue
      tried.set(item.id, { slices: slices.join(), at: clock() })
      await start(item.id, slices).catch((error: unknown) => console.error(`[pr-review] ${item.id}: the next slices could not start`, error))
    }
  }
}

const startSlices = async (id: string, slices: string[]): Promise<void> => {
  // A slice that found no room counts as started, so it is taken back before it is asked for again.
  await change(id, (current) => (current.launch ? { ...current, launch: { ...current.launch, started: current.launch.started.filter((slice) => !slices.includes(slice)) } } : current))
  await runStep(id, { step: 'launch', mode: 'herdr', slices })
}

registerTimer({ name: 'next-slices', label: 'Next slices of a build', everyMs: 2 * 60_000, safety: 'outward', run: unlessPaused(createNextSlices({ items: async () => (await listWork()).items, start: startSlices, clock: Date.now })) })
