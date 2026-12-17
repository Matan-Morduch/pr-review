import { freeSlots, startableSlices } from '../src/factory/itemWork.ts'
import { titleOf, type WorkItem } from '../src/work/work.ts'
import { STANDALONE } from '../src/factory/autopilotWork.ts'
import { levelOfBuild, limitToday, noteRun, unlessPaused } from './autopilot.ts'
import { machineRoom } from './machines.ts'
import { HttpError } from './store.ts'
import { registerTimer } from './timers.ts'
import { change, listWork, runKey, runStep } from './work.ts'

const AGAIN_MS = 30 * 60_000
const BUILDS_PER_TICK = 2

export interface NextSlicesDeps {
  items: () => Promise<(WorkItem & { running: boolean })[]>
  start: (id: string, slices: string[]) => Promise<unknown>
  mayStart: () => Promise<boolean>
  // The row "Start the next slices" of the build's Autopilot table is By itself.
  byItself: (item: WorkItem) => Promise<boolean>
  // How many more sessions the machines have room for now.
  room: () => Promise<number>
  noRoom: (id: string) => Promise<unknown>
  // Counts towards the daily cap and the budget.
  started: (item: WorkItem) => Promise<unknown>
  clock: () => number
}

export const createNextSlices = ({ items, start, mayStart, byItself, room, noRoom, started, clock }: NextSlicesDeps) => {
  // Each try is a whole run of the lead, so a failed one is not asked for again right away.
  const tried = new Map<string, { slices: string; at: number }>()
  return async (): Promise<void> => {
    const waiting = (await items()).flatMap((item) => {
      const slices = item.running ? [] : startableSlices(item, clock())
      const last = tried.get(item.id)
      return slices.length === 0 || (last?.slices === slices.join() && clock() - last.at < AGAIN_MS) ? [] : [{ item, id: item.id, slices }]
    })
    const ready: typeof waiting = []
    for (const build of waiting) if (await byItself(build.item)) ready.push(build)
    if (ready.length === 0 || !(await mayStart())) return
    let left = await room()
    let builds = 0
    for (const { item, id, slices } of ready) {
      if (builds === BUILDS_PER_TICK) break
      const atOnce = item.launch?.parallel ?? 'fit'
      const free = Math.min(freeSlots(item, atOnce, left), left)
      // A full slot count is shown on the page; only a lack of machine room is stored.
      if (free <= 0) {
        if (left <= 0) await noRoom(id)
        continue
      }
      const now = slices.slice(0, free)
      builds += 1
      left -= now.length
      tried.set(id, { slices: slices.join(), at: clock() })
      await start(id, now).then(() => started(item)).catch((error: unknown) => console.error(`[pr-review] ${id}: the next slices could not start`, error))
    }
  }
}

// A slice that did not get a session counts as started, so it is taken back before it is asked for again.
const takeBack = (id: string, slices: readonly string[], by: 'you' | 'app') =>
  change(id, (current) => {
    if (!current.launch) return current
    const autoStarts = { ...current.launch.autoStarts }
    for (const slice of slices) autoStarts[slice] = by === 'you' ? 0 : (autoStarts[slice] ?? 0) + 1
    return { ...current, launch: { ...current.launch, autoStarts, noRoom: false, started: current.launch.started.filter((slice) => !slices.includes(slice)) } }
  })

export const startSlices = async (id: string, slices: string[], by: 'you' | 'app' = 'app'): Promise<void> => {
  await takeBack(id, slices, by)
  await runStep(id, { step: 'launch', mode: 'herdr', slices })
}

export const buildSlices = async (body: Record<string, unknown>) => {
  const id = typeof body.id === 'string' ? body.id : ''
  const item = (await listWork()).items.find((candidate) => candidate.id === id)
  if (!item) throw new HttpError(404, 'This work item does not exist')
  const wanted = Array.isArray(body.slices) ? body.slices.filter((slice): slice is string => typeof slice === 'string') : []
  const left = item.slices.map((slice) => slice.id).filter((slice) => item.buildMarks?.[slice]?.pr == null && (wanted.length > 0 ? wanted.includes(slice) : !item.launch?.started.includes(slice)))
  if (left.length === 0) throw new HttpError(409, 'Every slice is started already')
  if (wanted.length > 0) await takeBack(id, left, 'you')
  return runStep(id, { step: 'launch', mode: 'herdr', guided: true, slices: left })
}

registerTimer({
  name: 'next-slices',
  label: 'Next slices of a build',
  everyMs: 2 * 60_000,
  safety: 'outward',
  run: unlessPaused(
    createNextSlices({
      items: async () => (await listWork()).items,
      start: startSlices,
      mayStart: async () => (await limitToday()) === null,
      byItself: async (item) => (await levelOfBuild(item.ticket)) === 'self',
      room: machineRoom,
      noRoom: (id) => change(id, (current) => (current.launch && !current.launch.noRoom ? { ...current, launch: { ...current.launch, noRoom: true } } : current)),
      started: (item) => noteRun({ project: item.ticket ?? STANDALONE, action: 'watch', key: `slices:${item.id}`, run: runKey(item.id, false), text: `The build goes on by itself: ${titleOf(item)}` }),
      clock: Date.now,
    }),
  ),
})
