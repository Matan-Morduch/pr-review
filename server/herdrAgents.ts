import { allMachines } from './machines.ts'
import { runRemoteNode } from './vm.ts'
import { listWork, REMOTE_SCRIPTS } from './work.ts'
import { herdrAgentRows } from '../src/hub/herdrAgents.ts'

const FRESH_MS = 20_000
const FIRST_WAIT_MS = 8_000
const LIST_TIMEOUT_MS = 30_000

type Row = ReturnType<typeof herdrAgentRows>[number]

let known: { at: number; rows: Row[] } | null = null
let reading: Promise<void> | null = null

const readAll = async () => {
  const [machines, { items }] = await Promise.all([allMachines(), listWork()])
  const owners = items.map((item) => ({ id: item.id, title: item.title, ticket: item.ticket ?? null, sessions: item.sessions ?? [] }))
  const lists = await Promise.all(
    machines.map((machine) =>
      runRemoteNode<{ agents: Record<string, unknown>[] }>(REMOTE_SCRIPTS.herdr(), {}, machine.host, LIST_TIMEOUT_MS)
        .then(({ agents }) => herdrAgentRows(machine, agents, owners))
        .catch(() => known?.rows.filter((row) => row.id.startsWith(`herdr:${machine.id}:`)) ?? []),
    ),
  )
  known = { at: Date.now(), rows: lists.flat() }
}

export const herdrAgents = async (): Promise<Row[]> => {
  if (!reading && (!known || Date.now() - known.at > FRESH_MS)) reading = readAll().finally(() => (reading = null))
  if (!known && reading) await Promise.race([reading, new Promise((resolve) => setTimeout(resolve, FIRST_WAIT_MS))])
  return known?.rows ?? []
}
