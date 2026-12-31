import { freeSlots, startableSlices } from '../src/factory/itemWork.ts'
import { isReady, shortOf } from '../src/hub/machinePick.ts'
import type { Priority } from '../src/hub/priority.ts'
import { inOrder } from '../src/work/waiting.ts'
import { titleOf, type WorkItem } from '../src/work/work.ts'
import { STANDALONE } from '../src/factory/autopilotWork.ts'
import { levelOfBuild, noteRun, unlessPaused } from './autopilot.ts'
import { machineLoads, machineRoom } from './machines.ts'
import { inLineFacts, lookAtWaiting, openingCount } from './waitingSessions.ts'
import { HttpError } from './store.ts'
import { registerTimer } from './timers.ts'
import { change, listWork, runKey, runStep } from './work.ts'

const REPO = process.env.PR_REVIEW_DEFAULT_REPO ?? 'anchor-g/mono'
const AGAIN_MS = 30 * 60_000
const BUILDS_PER_TICK = 2

export interface NextSlicesDeps {
  items: () => Promise<(WorkItem & { running: boolean })[]>
  start: (id: string, slices: string[]) => Promise<unknown>
  // The row "Start the next part of the plan" of the build's Autopilot table is By itself.
  byItself: (item: WorkItem) => Promise<boolean>
  level: (item: WorkItem) => Promise<Priority>
  // The machine of the build answers and has the memory for one more run of its lead.
  leadFits: (item: WorkItem) => Promise<boolean>
  // How many more sessions the machines have room for now.
  room: () => Promise<number>
  noRoom: (id: string) => Promise<unknown>
  started: (item: WorkItem) => Promise<unknown>
  clock: () => number
}

export const createNextSlices = ({ items, start, byItself, level, leadFits, room, noRoom, started, clock }: NextSlicesDeps) => {
  // Each try is a whole run of the lead, so a failed one is not asked for again right away.
  const tried = new Map<string, { slices: string; at: number }>()
  return async (): Promise<void> => {
    const waiting = (await items()).flatMap((item) => {
      const slices = item.running ? [] : startableSlices(item, clock())
      const last = tried.get(item.id)
      return slices.length === 0 || (last?.slices === slices.join() && clock() - last.at < AGAIN_MS) ? [] : [{ item, id: item.id, slices }]
    })
    const ready: ((typeof waiting)[number] & { level: Priority; since: number })[] = []
    for (const build of waiting) if (await byItself(build.item)) ready.push({ ...build, level: await level(build.item), since: Date.parse(build.item.launch?.noRoomSince ?? build.item.launch?.at ?? '') || 0 })
    if (ready.length === 0) return
    let left = await room()
    let builds = 0
    for (const { item, id, slices, level: rank } of inOrder(ready)) {
      if (builds === BUILDS_PER_TICK) break
      const atOnce = item.launch?.parallel ?? 'fit'
      // The sessions of a low project wait in the line themselves, so its lead writes them at once and their 2 hours begin.
      const isLow = rank === 'low'
      const places = isLow ? ((await leadFits(item)) ? slices.length : 0) : left
      const free = Math.min(freeSlots(item, atOnce, places), places)
      // A full slot count is shown on the page; only a lack of machine room is stored.
      if (free <= 0) {
        if (places <= 0) await noRoom(id)
        continue
      }
      const now = slices.slice(0, free)
      builds += 1
      if (!isLow) left -= now.length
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
    return { ...current, launch: { ...current.launch, autoStarts, noRoom: false, noRoomSince: undefined, started: current.launch.started.filter((slice) => !slices.includes(slice)) } }
  })

export const startSlices = async (id: string, slices: string[], by: 'you' | 'app' = 'app'): Promise<void> => {
  await takeBack(id, slices, by)
  await runStep(id, { step: 'launch', mode: 'herdr', slices })
}

export const buildSlices = async (body: Record<string, unknown>) => {
  const id = typeof body.id === 'string' ? body.id : ''
  const item = (await listWork()).items.find((candidate) => candidate.id === id)
  if (!item) throw new HttpError(404, 'This item does not exist any more. Reload the page.')
  const wanted = Array.isArray(body.slices) ? body.slices.filter((slice): slice is string => typeof slice === 'string') : []
  const left = item.slices.map((slice) => slice.id).filter((slice) => item.buildMarks?.[slice]?.pr == null && (wanted.length > 0 ? wanted.includes(slice) : !item.launch?.started.includes(slice)))
  if (left.length === 0) throw new HttpError(409, 'Every part is started already')
  if (wanted.length > 0) await takeBack(id, left, 'you')
  return runStep(id, { step: 'launch', mode: 'herdr', guided: true, slices: left })
}

const startNext = createNextSlices({
  items: async () => (await listWork()).items,
  start: startSlices,
  byItself: async (item) => (await levelOfBuild(item.ticket)) === 'self',
  level: async (item) => (await inLineFacts())(item).level,
  leadFits: async (item) => {
    const load = (await machineLoads(REPO, false)).loads.find((known) => known.id === item.machine)
    return load !== undefined && isReady(load) && shortOf(load) === null
  },
  room: async () => Math.max(0, (await machineRoom()) - openingCount()),
  noRoom: (id) => change(id, (current) => (current.launch && !current.launch.noRoom ? { ...current, launch: { ...current.launch, noRoom: true, noRoomSince: new Date().toISOString() } } : current)),
  started: (item) => noteRun({ project: item.ticket ?? STANDALONE, action: 'watch', key: `slices:${item.id}`, run: runKey(item.id, false), text: `The build goes on by itself: ${titleOf(item)}` }),
  clock: Date.now,
})

registerTimer({
  name: 'next-slices',
  label: 'Next parts of a build, and sessions that wait for room',
  everyMs: 2 * 60_000,
  safety: 'outward',
  run: unlessPaused(async () => {
    // First who waits already, so the next parts get only what is left.
    await lookAtWaiting()
    await startNext()
  }),
})
