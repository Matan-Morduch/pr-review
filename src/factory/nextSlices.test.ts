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
    mayStart: async () => true,
    byItself: async () => true,
    hasRoom: async () => true,
    noRoom: async () => undefined,
    started: async () => undefined,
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

const deps = (over: Partial<Parameters<typeof createNextSlices>[0]> = {}) => {
  const started: string[] = []
  return { started, tick: createNextSlices({ items: async () => [item()], start: async (id, slices) => void started.push(`${id}:${slices.join()}`), mayStart: async () => true, byItself: async () => true, hasRoom: async () => true, noRoom: async () => undefined, started: async () => undefined, clock: () => 0, ...over }) }
}

it('starts nothing over the daily cap or budget, or while no machine has room', async () => {
  const capped = deps({ mayStart: async () => false })
  await capped.tick()
  const full = deps({ hasRoom: async () => false })
  await full.tick()
  expect([...capped.started, ...full.started]).toEqual([])
})

it('counts each build it starts as a run of Autopilot, and one that failed not', async () => {
  const counted: string[] = []
  await deps({ started: async ({ id }) => void counted.push(id) }).tick()
  await deps({ started: async ({ id }) => void counted.push(id), start: () => Promise.reject(new Error('no')) }).tick()
  expect(counted).toEqual(['w-aaaaaaaa'])
})

it('a first start with many waiting builds starts two, not all', async () => {
  const many = Array.from({ length: 6 }, (_, at) => ({ ...item(), id: `w-aaaaaaa${at}` }))
  const { started, tick } = deps({ items: async () => many })
  await tick()
  expect(started).toHaveLength(2)
  await tick()
  expect(new Set(started).size).toBe(4)
})

it('does not retry a slice for ever: after five tries it waits for you', async () => {
  const { started, tick } = deps({ items: async () => [item({ launch: { mode: 'herdr', parallel: 2, started: ['S1', 'S2'], at: '', autoStarts: { S1: 5 } } })] })
  await tick()
  expect(started).toEqual([])
})

it('starts by itself only the builds whose Autopilot row says By itself; Ask me and Never leave them to you', async () => {
  const builds = [item(), { ...item(), id: 'w-bbbbbbbb' }]
  const roomless: string[] = []
  const { started, tick } = deps({ items: async () => builds, byItself: async ({ id }) => id === 'w-bbbbbbbb', noRoom: async (id) => void roomless.push(id) })
  await tick()
  expect(started).toEqual(['w-bbbbbbbb:S1'])
  const asked = deps({ byItself: async () => false, hasRoom: async () => false, noRoom: async (id) => void roomless.push(id) })
  await asked.tick()
  expect([...asked.started, ...roomless]).toEqual([])
})
