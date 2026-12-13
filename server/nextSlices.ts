import { startableSlices } from '../src/factory/itemWork.ts'
import { registerTimer } from './timers.ts'
import { change, listWork, runStep } from './work.ts'

export const startNextSlices = async (): Promise<void> => {
  const { items } = await listWork()
  for (const item of items) {
    const slices = item.running ? [] : startableSlices(item)
    if (slices.length === 0) continue
    // A slice that found no room counts as started, so it is taken back before it is asked for again.
    await change(item.id, (current) => (current.launch ? { ...current, launch: { ...current.launch, started: current.launch.started.filter((id) => !slices.includes(id)) } } : current))
    await runStep(item.id, { step: 'launch', mode: 'herdr', slices }).catch((error: unknown) => console.error(`[pr-review] ${item.id}: the next slices could not start`, error))
  }
}

registerTimer({ name: 'next-slices', label: 'Next slices of a build', everyMs: 2 * 60_000, safety: 'outward', run: startNextSlices })
