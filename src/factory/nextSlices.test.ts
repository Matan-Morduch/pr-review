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
    byItself: async () => true,
    level: async () => 'normal',
    leadFits: async () => true,
    room: async () => 9,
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
  return { started, tick: createNextSlices({ items: async () => [item()], start: async (id, slices) => void started.push(`${id}:${slices.join()}`), byItself: async () => true, level: async () => 'normal', leadFits: async () => true, room: async () => 9, noRoom: async () => undefined, started: async () => undefined, clock: () => 0, ...over }) }
}

it('starts nothing while no machine has room', async () => {
  const full = deps({ room: async () => 0 })
  await full.tick()
  expect(full.started).toEqual([])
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
  const asked = deps({ byItself: async () => false, room: async () => 0, noRoom: async (id) => void roomless.push(id) })
  await asked.tick()
  expect([...asked.started, ...roomless]).toEqual([])
})

it('starts only as many slices as there are free slots, and none while every slot is used', async () => {
  const slices = [slice('S1'), slice('S2', ['S1']), slice('S6', ['S1']), slice('S8', ['S1'])]
  const marks = { S1: { state: 'done' as const, pr: 1, note: '' } }
  const open = (id: string) => ({ name: `work-${id.toLowerCase()}`, machine: 'vm', branch: id, at: '' })
  const waiting = item({ slices, buildMarks: marks, launch: { mode: 'herdr', parallel: 2, started: ['S1'], at: '' }, sessions: [open('S1')] })
  const one = deps({ items: async () => [waiting] })
  await one.tick()
  expect(one.started).toEqual(['w-aaaaaaaa:S2,S6'])
  const busy = item({ slices, buildMarks: marks, launch: { mode: 'herdr', parallel: 2, started: ['S1', 'S2', 'S6'], at: '' }, sessions: [open('S1'), open('S2'), open('S6')] })
  const roomless: string[] = []
  const two = deps({ items: async () => [busy], noRoom: async (id) => void roomless.push(id) })
  await two.tick()
  expect([...two.started, ...roomless]).toEqual([])
})

it('with "as many as fit" starts as many as the machines have room for, and marks a build that found none', async () => {
  const slices = [slice('S1'), slice('S2'), slice('S3')]
  const fit = item({ slices, launch: { mode: 'herdr', parallel: 'fit', started: [], at: '' }, sessions: [] })
  const some = deps({ items: async () => [fit], room: async () => 2 })
  await some.tick()
  expect(some.started).toEqual(['w-aaaaaaaa:S1,S2'])
  const roomless: string[] = []
  const none = deps({ items: async () => [fit], room: async () => 0, noRoom: async (id) => void roomless.push(id) })
  await none.tick()
  expect([none.started, roomless]).toEqual([[], ['w-aaaaaaaa']])
})

it('gives the room to high projects first, then to the one that waited longest', async () => {
  const build = (id: string, noRoomSince: string) => ({ ...item({ slices: [slice('S1')], sessions: [], launch: { mode: 'herdr', parallel: 'fit', started: [], at: '2026-12-13T10:00:00Z', noRoom: true, noRoomSince } }), id })
  const builds = [build('w-young', '2026-12-13T12:00:00Z'), build('w-old', '2026-12-13T11:00:00Z'), build('w-high', '2026-12-13T13:00:00Z')]
  const { started, tick } = deps({ items: async () => builds, level: async ({ id }) => (id === 'w-high' ? 'high' : 'normal'), room: async () => 2 })
  await tick()
  expect(started).toEqual(['w-high:S1', 'w-old:S1'])
})

it('lets the lead of a low project write its sessions while the machines are full: they wait in the line themselves', async () => {
  const roomless: string[] = []
  const build = item({ slices: [slice('S1'), slice('S2')], sessions: [], launch: { mode: 'herdr', parallel: 'fit', started: [], at: '' } })
  const low = { items: async () => [build], level: async () => 'low' as const, room: async () => 0, noRoom: async (id: string) => void roomless.push(id) }
  const { started, tick } = deps(low)
  await tick()
  expect(started).toEqual(['w-aaaaaaaa:S1,S2'])
  const short = deps({ ...low, leadFits: async () => false })
  await short.tick()
  expect([short.started, roomless]).toEqual([[], ['w-aaaaaaaa']])
})

it('does not ask the lead again for a part whose session waits', async () => {
  const waiting = [{ request: { machine: 'vm', name: 'work-s1', branch: 'b', base: 'master', prompt: 'x' }, since: '2026-12-13T10:00:00Z', why: null }]
  const { started, tick } = deps({ items: async () => [item({ waiting, launch: { mode: 'herdr', parallel: 1, started: ['S1'], at: '2026-12-13T10:00:00Z' }, sessions: [full] })], clock: () => Date.parse('2026-12-14T10:00:00Z') })
  await tick()
  expect(started).toEqual([])
})
