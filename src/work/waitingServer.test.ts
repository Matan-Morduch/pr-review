import { beforeEach, describe, expect, it } from 'vitest'
import { createWaiting, type InLineFacts, type OpenAnswer, type WaitingDeps } from '../../server/waitingSessions.ts'
import type { MachineLoad } from '../hub/machinePick'
import { emptyWork, type WorkItem } from './work'

const GB = 1024 ** 3
const ID = 'w-aaaaaaaa'
const OTHER = 'w-bbbbbbbb'
const MIN = 60_000
const load = (id: string, over: Partial<MachineLoad> = {}): MachineLoad => ({ id, reachable: true, problems: [], cpus: 8, load1: 1, cpuUsed: 0.6, freeMemBytes: 30 * GB, totalMemBytes: 64 * GB, freeDiskBytes: 200 * GB, sessions: 1, herdr: true, checkedAt: '', ...over })
const ask = (name: string, machine = 'homebox') => ({ machine, name, branch: `b-${name}`, base: 'master', prompt: `Build ${name}` })
const work = (id: string, over: Partial<WorkItem> = {}): WorkItem => ({ ...emptyWork(id, 'ticket', 'homebox', '2026-12-31T00:00:00Z'), ...over })

const world = {
  now: 0,
  paused: false,
  saved: new Map<string, WorkItem>(),
  running: new Set<string>(),
  facts: {} as Record<string, Partial<InLineFacts>>,
  loads: [] as MachineLoad[],
  opened: [] as string[],
  failed: [] as string[],
  answer: (async () => ({})) as (machine: string, name: string) => Promise<OpenAnswer>,
}
const deps: WaitingDeps = {
  items: async () => [...world.saved.values()].map((item) => ({ ...item, running: world.running.has(item.id) })),
  change: async (id, apply) => {
    const next = structuredClone(apply(world.saved.get(id) as WorkItem))
    world.saved.set(id, next)
    return next
  },
  facts: async () => (item) => ({ level: 'normal', project: item.id, closed: item.archived, ...world.facts[item.id] }),
  byItself: async () => true,
  loads: async () => structuredClone(world.loads),
  machines: async () => ['homebox', 'dev-vm'].map((id) => ({ id, name: id })),
  open: async (_id, request, machine) => {
    world.opened.push(`${request.name}@${machine}`)
    return world.answer(machine, request.name)
  },
  failed: async (id) => void world.failed.push(id),
  paused: async () => world.paused,
  clock: () => world.now,
}
const item = (id = ID) => world.saved.get(id) as WorkItem
const settled = () => new Promise((resolve) => setTimeout(resolve, 5))
const tick = async (app: ReturnType<typeof createWaiting>) => {
  await app.look()
  await settled()
}
const full = { cpuUsed: 0.95 }

let app: ReturnType<typeof createWaiting>
beforeEach(() => {
  Object.assign(world, { now: Date.parse('2026-12-31T12:00:00Z'), paused: false, saved: new Map([[ID, work(ID)], [OTHER, work(OTHER)]]), running: new Set(), facts: {}, loads: [load('homebox')], opened: [], failed: [], answer: async () => ({}) })
  app = createWaiting(deps)
})

describe('a session a lead asks for', () => {
  it('opens at once when there is room, and the chat says so', async () => {
    expect(await app.request(ID, [ask('s1')])).toBe(1)
    expect(item().waiting).toEqual([])
    expect(item().sessions).toMatchObject([{ name: 's1', machine: 'homebox', branch: 'b-s1' }])
    expect(item().messages.at(-1)?.text).toBe('The app: Claude started s1 in a terminal on homebox, on branch b-s1.')
  })

  it('is saved whole while it waits, also for a normal project, and is no failed session', async () => {
    world.loads = [load('homebox', full)]
    expect(await app.request(ID, [ask('s1')])).toBe(1)
    expect(item().waiting).toEqual([{ request: ask('s1'), since: new Date(world.now).toISOString(), why: { kind: 'nowhere', machine: 'homebox' } }])
    expect(item().sessions ?? []).toEqual([])
    expect(item().messages.at(-1)?.text).toContain('s1 waits for room: No machine has room.')
  })

  it('starts after a restart of the app, once', async () => {
    world.loads = [load('homebox', full)]
    await app.request(ID, [ask('s1')])
    world.loads = [load('homebox')]
    const next = createWaiting(deps)
    await tick(next)
    await tick(next)
    expect(world.opened).toEqual(['s1@homebox'])
    expect(item().messages.at(-1)?.text).toContain('Claude started s1')
  })

  it('asked for twice while it waits keeps its place and is one session', async () => {
    world.loads = [load('homebox', full)]
    await app.request(ID, [ask('s1')])
    const { since } = item().waiting?.[0] ?? {}
    world.now += 5 * MIN
    await app.request(ID, [{ ...ask('s1'), prompt: 'better' }])
    expect(item().waiting).toMatchObject([{ since, request: { prompt: 'better' } }])
  })

  it('asked for once more just after it started opens nothing', async () => {
    await app.request(ID, [ask('s1')])
    expect(await app.request(ID, [ask('s1')])).toBe(0)
    expect(world.opened).toEqual(['s1@homebox'])
  })
})

describe('never twice', () => {
  const slow = () => {
    let end = () => undefined as void
    world.answer = () => new Promise((resolve) => (end = () => resolve({})))
    return () => end()
  }

  it('two looks and a click while it opens', async () => {
    world.loads = [load('homebox', full)]
    await app.request(ID, [ask('s1')])
    world.loads = [load('homebox')]
    const end = slow()
    await Promise.all([app.look(), app.look()])
    await expect(app.startNow(ID, 's1', null)).rejects.toThrow('starting already')
    end()
    await settled()
    await expect(app.startNow(ID, 's1', null)).rejects.toThrow('does not wait any more')
    expect(world.opened).toEqual(['s1@homebox'])
  })

  it('a click and a look at the same moment', async () => {
    world.facts[ID] = { level: 'low' }
    world.loads = [load('homebox', full)]
    await app.request(ID, [ask('s1')])
    world.loads = [load('homebox')]
    await Promise.allSettled([app.startNow(ID, 's1', null), app.look()])
    await settled()
    expect(world.opened).toEqual(['s1@homebox'])
  })

  it('a restart while it opens: only after 5 minutes, on that machine only, and what is there counts as started', async () => {
    slow()
    void app.request(ID, [ask('s1')])
    await settled()
    expect(item().waiting).toMatchObject([{ opening: { machine: 'homebox' } }])
    const next = createWaiting(deps)
    world.loads = [load('homebox', full), load('dev-vm')]
    world.answer = async () => ({ error: 'an agent named s1 already runs there' })
    world.now += 4 * MIN
    await tick(next)
    expect(world.opened).toHaveLength(1)
    world.now += 2 * MIN
    await tick(next)
    expect(world.opened).toEqual(['s1@homebox', 's1@homebox'])
    expect(item().waiting).toEqual([])
    expect(item().sessions).toMatchObject([{ name: 's1', machine: 'homebox' }])
    expect(item().sessions?.[0].error).toBeUndefined()
  })

  it('a machine that stops answering while it opens: it waits for that machine, and is found there', async () => {
    world.facts[ID] = { level: 'low' }
    world.answer = async () => ({ error: 'ssh failed', lost: true })
    await app.request(ID, [ask('s1')])
    expect(item().waiting).toMatchObject([{ unsure: 'homebox', why: { kind: 'down' } }])
    world.loads = [load('homebox', { reachable: false }), load('dev-vm')]
    await tick(app)
    expect(world.opened).toHaveLength(1)
    world.loads = [load('homebox')]
    world.answer = async () => ({ error: 'an agent named s1 already runs there' })
    await tick(app)
    expect(item().sessions).toMatchObject([{ name: 's1', machine: 'homebox' }])
  })
})

describe('a low project', () => {
  beforeEach(() => void (world.facts[ID] = { level: 'low' }))

  it('waits, starts after 2 hours, and follows a change of its priority at the next look', async () => {
    world.loads = [load('homebox', full), load('dev-vm')]
    await app.request(ID, [ask('s1')])
    expect(item().waiting?.[0].why).toMatchObject({ kind: 'full', machine: 'homebox', until: new Date(world.now + 120 * MIN).toISOString() })
    world.now += 119 * MIN
    await tick(app)
    expect(world.opened).toEqual([])
    world.facts[ID] = { level: 'normal' }
    await tick(app)
    expect(world.opened).toEqual(['s1@dev-vm'])
    world.facts[ID] = { level: 'low' }
    await app.request(ID, [ask('s2')])
    world.now += 120 * MIN
    await tick(app)
    expect(world.opened).toEqual(['s1@dev-vm', 's2@homebox'])
  })

  it('does not try another machine when its own cannot open it', async () => {
    world.loads = [load('homebox'), load('dev-vm')]
    world.answer = async () => ({ error: 'Claude did not finish starting' })
    await app.request(ID, [ask('s1')])
    expect(world.opened).toEqual(['s1@homebox'])
    expect(item().sessions).toMatchObject([{ error: 'Claude did not finish starting' }])
  })

  it('gives way to a part of a high project that waits for a machine', async () => {
    world.facts[OTHER] = { level: 'high', project: 'CRM' }
    world.saved.set(OTHER, work(OTHER, { guided: true, slices: [{ id: 'S1', title: 'S1', lane: '', dependsOn: [], tasks: 1, summary: '' }], launch: { mode: 'herdr', parallel: 'fit', started: [], at: '2026-12-31T10:00:00Z', noRoom: true } }))
    await app.request(ID, [ask('s1')])
    expect(item().waiting?.[0].why).toMatchObject({ kind: 'ahead', first: 'CRM' })
  })
})

describe('your click', () => {
  beforeEach(async () => {
    world.facts[ID] = { level: 'low' }
    world.loads = [load('homebox', full), load('dev-vm')]
    await app.request(ID, [ask('s1')])
  })

  it('starts it here although the machine is full and Autopilot is paused', async () => {
    world.paused = true
    await app.startNow(ID, 's1', 'homebox')
    await settled()
    expect(world.opened).toEqual(['s1@homebox'])
  })

  it('starts it on the other machine, if that still has room', async () => {
    world.loads = [load('homebox', full), load('dev-vm', full)]
    await expect(app.startNow(ID, 's1', 'dev-vm')).rejects.toThrow('Nothing started. dev-vm has no room any more.')
    world.loads = [load('homebox', full), load('dev-vm')]
    await app.startNow(ID, 's1', 'dev-vm')
    await settled()
    expect(world.opened).toEqual(['s1@dev-vm'])
  })

  it('says what holds it when memory is short, and it still waits', async () => {
    world.loads = [load('homebox', { freeMemBytes: GB })]
    await expect(app.startNow(ID, 's1', 'homebox')).rejects.toThrow('Nothing started. homebox has too little memory free.')
    expect(item().waiting).toHaveLength(1)
  })
})

it('starts nothing for closed work, and goes on when it is opened again', async () => {
  world.loads = [load('homebox', full)]
  await app.request(ID, [ask('s1')])
  world.loads = [load('homebox')]
  world.facts[ID] = { closed: true }
  await tick(app)
  expect(world.opened).toEqual([])
  world.facts[ID] = {}
  await tick(app)
  expect(world.opened).toEqual(['s1@homebox'])
})

it('tells the build when a session that waited did not open', async () => {
  world.loads = [load('homebox', full)]
  await app.request(ID, [ask('s1')])
  world.loads = [load('homebox')]
  world.answer = async () => ({ error: 'the branch master is not on GitHub; push it first' })
  await tick(app)
  expect(world.failed).toEqual([ID])
})
