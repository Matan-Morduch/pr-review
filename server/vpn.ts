import path from 'node:path'
import { databasePlace, isVpnDown, nextVpnState, vpnAddressOf, vpnDownFacts, vpnReason, vpnStatesFrom, type VpnStates } from '../src/hub/vpn.ts'
import { allMachines, type Machine, machineLoads } from './machines.ts'
import { DATA_DIR, readJson, writeJson } from './store.ts'
import { registerTimer } from './timers.ts'
import { runRemoteNode } from './vm.ts'

const FILE = path.join(DATA_DIR, 'vpn-checks.json')
const EVERY_MS = 60_000
const CONNECT_TIMEOUT_MS = 3000
const SSH_TIMEOUT_MS = 30_000
const REPO = process.env.PR_REVIEW_DEFAULT_REPO ?? 'anchor-g/mono'

// A plain TCP connect from the machine itself: it sends nothing, so it only says whether the address answers.
const VPN_SCRIPT = String.raw`
const net = require('net')
const socket = net.connect({ host: INPUT.host, port: INPUT.port })
let answered = false
const done = (up, detail) => { if (answered) return; answered = true; socket.destroy(); process.stdout.write('\n@@RESULT@@' + JSON.stringify({ up, detail })) }
socket.setTimeout(INPUT.timeoutMs, () => done(false, 'no answer within ' + INPUT.timeoutMs / 1000 + 's'))
socket.on('connect', () => done(true, ''))
socket.on('error', (error) => done(false, String(error.code || error.message).slice(0, 120)))
`

export const readVpnStates = async (): Promise<VpnStates> => vpnStatesFrom(await readJson(FILE))

let writing: Promise<unknown> = Promise.resolve()
const change = (work: (states: VpnStates) => VpnStates): Promise<VpnStates> => {
  const next = writing.then(async () => {
    const before = await readVpnStates()
    const after = work(before)
    // Only a change of up or down, or of the address, is written: the file is a topic, and a tick a minute must not wake the pages.
    if (JSON.stringify(Object.entries(after).map(([id, state]) => [id, state.address, state.up, state.since])) !== JSON.stringify(Object.entries(before).map(([id, state]) => [id, state.address, state.up, state.since]))) await writeJson(FILE, after)
    return after
  })
  writing = next.catch(() => undefined)
  return next
}

// The machine did not answer over ssh: nothing is known about its VPN, so the last state stays.
export const checkVpn = async (machine: Machine): Promise<void> => {
  const address = machine.vpnCheck
  const target = vpnAddressOf(address)
  if (!address || !target) return
  const answer = await runRemoteNode<{ up: boolean; detail: string }>(VPN_SCRIPT, { ...target, timeoutMs: CONNECT_TIMEOUT_MS }, machine.host, SSH_TIMEOUT_MS).catch(() => null)
  if (!answer || typeof answer.up !== 'boolean') return
  await change((states) => ({ ...states, [machine.id]: nextVpnState(states[machine.id], address, { up: answer.up, detail: String(answer.detail ?? '') }, new Date().toISOString()) }))
}

export const checkAllVpns = async (): Promise<void> => {
  const machines = (await allMachines()).filter((machine) => machine.vpnCheck)
  await Promise.all(machines.map(checkVpn))
}

registerTimer({ name: 'vpn-watch', label: 'VPN of the machines', everyMs: EVERY_MS, safety: 'outward', run: checkAllVpns })

export const vpnDownIds = async (): Promise<Set<string>> => {
  const [machines, states] = await Promise.all([allMachines(), readVpnStates()])
  return new Set(machines.filter((machine) => isVpnDown(machine, states)).map((machine) => machine.id))
}

export const vpnDownNow = async () => vpnDownFacts(await allMachines(), await readVpnStates())

export interface DatabasePlace {
  machine: Machine
  // Why it does not run where it was meant to, or why it still does.
  note: string | null
}

// Work that reads the database skips a machine whose VPN is down. With no other machine for it, it runs there anyway and says why.
export const placeDatabaseWork = async (wanted: Machine): Promise<DatabasePlace> => {
  const down = await vpnDownIds()
  if (!down.has(wanted.id)) return { machine: wanted, note: null }
  const [machines, { loads }] = await Promise.all([allMachines(), machineLoads(REPO, false)])
  const place = databasePlace(wanted.id, loads, down)
  const machine = machines.find((candidate) => candidate.id === place.id)
  if (place.instead && machine) return { machine, note: `VPN down on ${wanted.name}, so this runs on ${machine.name}.` }
  return { machine: wanted, note: `VPN down on ${wanted.name} and no other machine can take it, so this runs there anyway and may fail.` }
}

// For a run that failed: when the VPN of its machine is down, that is the reason to show.
export const withVpnReason = async (machine: Pick<Machine, 'id' | 'name'> | null, raw: string): Promise<string> =>
  machine && (await vpnDownIds()).has(machine.id) ? vpnReason(machine.name, raw) : raw
