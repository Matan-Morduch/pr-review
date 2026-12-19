import { type MachineLoad, recommendMachine } from './machinePick'

export const DEFAULT_VPN_ADDRESS = '10.105.0.50:5432'

export interface VpnState {
  address: string
  up: boolean
  // When it last went up or down.
  since: string
  checkedAt: string
  detail: string
}

export type VpnStates = Record<string, VpnState>

const HOST = /^[A-Za-z0-9][A-Za-z0-9.-]{0,252}$/
const PORT = /^\d{1,5}$/

export const vpnAddressOf = (raw: unknown): { host: string; port: number } | null => {
  if (typeof raw !== 'string') return null
  const [host, port, ...rest] = raw.trim().split(':')
  if (rest.length > 0 || !HOST.test(host ?? '') || !PORT.test(port ?? '')) return null
  const number = Number(port)
  return number >= 1 && number <= 65535 ? { host, port: number } : null
}

export const nextVpnState = (before: VpnState | undefined, address: string, answer: { up: boolean; detail: string }, at: string): VpnState => {
  const same = before !== undefined && before.address === address && before.up === answer.up
  return { address, up: answer.up, since: same ? before.since : at, checkedAt: at, detail: answer.detail }
}

const isState = (value: unknown): value is VpnState => {
  const state = value as Partial<VpnState> | null
  return typeof state === 'object' && state !== null && typeof state.address === 'string' && typeof state.up === 'boolean' && typeof state.since === 'string' && typeof state.checkedAt === 'string' && typeof state.detail === 'string'
}

export const vpnStatesFrom = (raw: unknown): VpnStates =>
  typeof raw === 'object' && raw !== null ? Object.fromEntries(Object.entries(raw).filter((entry): entry is [string, VpnState] => isState(entry[1]))) : {}

export interface VpnMachine {
  id: string
  vpnCheck?: string
}

// What was found for an address the machine no longer checks says nothing about it.
export const vpnStateOf = (machine: VpnMachine, states: VpnStates): VpnState | null => {
  const state = states[machine.id]
  return machine.vpnCheck !== undefined && state?.address === machine.vpnCheck ? state : null
}

export const isVpnDown = (machine: VpnMachine, states: VpnStates): boolean => vpnStateOf(machine, states)?.up === false

const two = (value: number) => String(value).padStart(2, '0')
const clock = (iso: string) => {
  const date = new Date(iso)
  return `${two(date.getHours())}:${two(date.getMinutes())}`
}

export const vpnHint = (name: string) => `Connect the VPN (OpenVPN Connect) on ${name}`

export const vpnTag = (state: Pick<VpnState, 'up' | 'since'> & Partial<VpnState> | null, name: string): { tone: 'done' | 'stopped'; text: string; hint: string | null } | null => {
  if (!state) return null
  return state.up ? { tone: 'done', text: 'VPN ok', hint: null } : { tone: 'stopped', text: `VPN down · since ${clock(state.since)}`, hint: vpnHint(name) }
}

// Jobs and work items whose prompt reads the production or demo database (the investigate, dev-test and reviewing-shipped-features skills).
const DATABASE_WORK = new Set(['investigate', 'devtest', 'verify', 'monitor', 'alert'])

export const needsDatabase = (kind: string): boolean => DATABASE_WORK.has(kind)

export const databasePlace = (wanted: string, loads: readonly MachineLoad[], down: ReadonlySet<string>): { id: string; instead: boolean } => {
  if (!down.has(wanted)) return { id: wanted, instead: false }
  const best = recommendMachine(loads.filter((load) => load.id !== wanted && !down.has(load.id)))
  return best ? { id: best, instead: true } : { id: wanted, instead: false }
}

export const vpnReason = (name: string, raw: string): string => {
  const said = raw.split('\n').map((line) => line.trim()).find(Boolean) ?? ''
  const prefix = `VPN down on ${name}`
  return said.startsWith(prefix) ? said : said ? `${prefix}: ${said}` : prefix
}

export interface VpnDownFact {
  id: string
  name: string
  since: string
}

export const vpnDownFacts = (machines: readonly (VpnMachine & { name: string })[], states: VpnStates): VpnDownFact[] =>
  machines.flatMap((machine) => {
    const state = vpnStateOf(machine, states)
    return state && !state.up ? [{ id: machine.id, name: machine.name, since: state.since }] : []
  })
