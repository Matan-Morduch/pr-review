import { expect, it } from 'vitest'
import { createNextSlices } from '../../server/nextSlices.ts'
import { emptyWork, type WorkItem } from '../work/work'

const slice = (id: string, dependsOn: string[] = []) => ({ ...({ id, title: id, dependsOn } as unknown as WorkItem['slices'][number]) })
const full = { name: 'ab-1-s1', machine: 'vm', branch: 'b', at: '2026-12-13T10:00:00Z', error: 'no machine has herdr running and room for a new session' }
const item = (over: Partial<WorkItem> = {}) => ({ ...emptyWork('w-aaaaaaaa', 'ticket', 'vm', '2026-12-13T10:00:00Z'), guided: true, running: false, slices: [slice('S1'), slice('S2')], launch: { mode: 'herdr' as const, parallel: 2, started: ['S1', 'S2'], at: '' }, sessions: [full], ...over })

it('asks the lead again only every half hour while no machine has room or its run fails', async () => {
  let now = 0
  let items = [item()]
  const started: string[] = []
  const tick = createNextSlices({
    items: async () => items,
    start: async (_id, slices) => {
      started.push(slices.join())
      throw new Error('the machine does not answer')
    },
    clock: () => now,
  })
  for (; now < 60 * 60_000; now += 2 * 60_000) await tick()
  expect(started).toEqual(['S1', 'S1'])
  // Another slice can start: that is new, so it does not wait.
  items = [item({ sessions: [full, { ...full, name: 'ab-1-s2' }] })]
  now = 61 * 60_000
  await tick()
  expect(started).toEqual(['S1', 'S1', 'S1,S2'])
  items = [{ ...item(), running: true }]
  now += 60 * 60_000
  await tick()
  expect(started).toHaveLength(3)
})
