import { allMachines } from './machines.ts'
import { runRemoteNode } from './vm.ts'
import { listWork, REMOTE_SCRIPTS } from './work.ts'
import { bump } from './topics.ts'
import { herdrAgentRows } from '../src/hub/herdrAgents.ts'
import { type TerminalReading, terminalsOf } from '../src/hub/terminals.ts'

const FRESH_MS = 20_000
const FIRST_WAIT_MS = 8_000
const LIST_TIMEOUT_MS = 30_000

type Row = ReturnType<typeof herdrAgentRows>[number]

let known: { at: number; rows: Row[]; reading: TerminalReading } | null = null
let reading: Promise<void> | null = null

const readAll = async () => {
  const [machines, { items }] = await Promise.all([allMachines(), listWork()])
  const owners = items.map((item) => ({ id: item.id, title: item.title, ticket: item.ticket ?? null, sessions: item.sessions ?? [] }))
  const lists = await Promise.all(
    machines.map((machine) =>
      runRemoteNode<{ agents: Record<string, unknown>[] }>(REMOTE_SCRIPTS.herdr(), {}, machine.host, LIST_TIMEOUT_MS)
        .then(({ agents }) => ({ rows: herdrAgentRows(machine, agents, owners), machine: [machine.id], terminals: terminalsOf(machine.id, agents) }))
        .catch(() => ({ rows: known?.rows.filter((row) => row.id.startsWith(`herdr:${machine.id}:`)) ?? [], machine: [], terminals: [] })),
    ),
  )
  const rows = lists.flatMap((list) => list.rows)
  const terminals: TerminalReading = { machines: lists.flatMap((list) => list.machine), terminals: lists.flatMap((list) => list.terminals) }
  const states = (seen: TerminalReading | undefined) => JSON.stringify(seen && [seen.machines, seen.terminals.map(({ lastAt: _lastAt, ...rest }) => rest)])
  if (JSON.stringify(rows) !== JSON.stringify(known?.rows) || states(terminals) !== states(known?.reading)) bump('herdr')
  known = { at: Date.now(), rows, reading: terminals }
}

const WANTED_MS = 6 * 60_000
let askedAt = 0

export const keepHerdrAgents = (): void => {
  if (reading || Date.now() - askedAt > WANTED_MS) return
  reading = readAll().finally(() => (reading = null))
}

export const herdrAgents = async (): Promise<Row[]> => {
  askedAt = Date.now()
  if (!reading && (!known || Date.now() - known.at > FRESH_MS)) reading = readAll().finally(() => (reading = null))
  if (!known && reading) await Promise.race([reading, new Promise((resolve) => setTimeout(resolve, FIRST_WAIT_MS))])
  return known?.rows ?? []
}

// Until the next reading a Claude that just got its answer counts as working.
export const markAnswered = (machine: string, name: string): void => {
  if (!known) return
  const terminals = known.reading.terminals.map((terminal) => (terminal.machine === machine && terminal.name === name ? { ...terminal, state: 'working' as const, questions: [], askedAt: null, askId: null, about: null } : terminal))
  const id = `herdr:${machine}:${name}`
  known = { ...known, rows: known.rows.map((row) => (row.id === id ? { ...row, needsYou: false, activity: '' } : row)), reading: { ...known.reading, terminals } }
  bump('herdr')
}

// After a stop the list has to say so at once, not at the next look.
export const forgetRow = (machine: string, name: string): void => {
  if (!known) return
  known = { ...known, rows: known.rows.filter((row) => row.id !== `herdr:${machine}:${name}`) }
  bump('herdr')
}

// For a page and for Autopilot: the last reading at once, and none when it is too old to say anything about now.
export const terminalsNow = (): TerminalReading | undefined => {
  askedAt = Date.now()
  return known && Date.now() - known.at < WANTED_MS ? known.reading : undefined
}
