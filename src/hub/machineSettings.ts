import type { MachineLoad } from './machinePick'
import { vpnAddressOf } from './vpn'

export interface MachineSettings {
  // Work goes here only when every other machine is full or down.
  useLast?: true
  // Percent of CPU: no new work starts at or above it.
  cpuLimit?: number
  // host:port the machine must reach over its VPN; work that needs the database skips the machine while it cannot.
  vpnCheck?: string
}

export interface StoredMachine extends MachineSettings {
  // Where the code of the usual repository is, when the app should not look for it itself: /path or ~/path.
  repoFolder?: string
  id: string
  name: string
  host: string
  account?: 'team'
}

const FOLDER = /^(~\/|\/)[A-Za-z0-9._/-]{1,300}$/

/** A folder somebody typed, as it is kept; null when it cannot be one. */
export const repoFolderFrom = (raw: unknown): string | null => {
  const folder = typeof raw === 'string' ? raw.trim().replace(/\/+$/, '') : ''
  return FOLDER.test(folder) && !folder.split('/').some((part) => part === '..' || part === '.') ? folder : null
}

const MIN_LIMIT = 10
const MAX_LIMIT = 100

const isLimit = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value) && value >= MIN_LIMIT && value <= MAX_LIMIT

const vpnOf = (raw: unknown): string | null => (vpnAddressOf(raw) ? String(raw).trim() : null)

const pick = (useLast: unknown, cpuLimit: unknown, vpnCheck: unknown): MachineSettings => {
  const vpn = vpnOf(vpnCheck)
  return { ...(useLast === true ? { useLast: true as const } : {}), ...(isLimit(cpuLimit) ? { cpuLimit } : {}), ...(vpn ? { vpnCheck: vpn } : {}) }
}

export const machineFrom = (raw: unknown): StoredMachine | null => {
  const value = raw as Partial<Record<keyof StoredMachine, unknown>> | null
  if (typeof value !== 'object' || value === null || typeof value.id !== 'string' || typeof value.name !== 'string' || typeof value.host !== 'string') return null
  const folder = repoFolderFrom(value.repoFolder)
  return { id: value.id, name: value.name, host: value.host, ...(folder ? { repoFolder: folder } : {}), ...(value.account === 'team' ? { account: 'team' as const } : {}), ...pick(value.useLast, value.cpuLimit, value.vpnCheck) }
}

export class SettingsError extends Error {}

export const settingsFrom = (body: Record<string, unknown>): MachineSettings => {
  const raw = body.cpuLimit
  const limit = raw === null || raw === undefined || raw === '' ? undefined : Number(raw)
  if (limit !== undefined && !isLimit(limit)) throw new SettingsError(`The CPU limit must be a whole number between ${MIN_LIMIT} and ${MAX_LIMIT}`)
  const vpn = body.vpnCheck === null || body.vpnCheck === undefined || body.vpnCheck === false || body.vpnCheck === '' ? undefined : body.vpnCheck
  if (vpn !== undefined && !vpnOf(vpn)) throw new SettingsError('The VPN check needs an address as host:port, like 10.105.0.50:5432')
  return pick(body.useLast, limit, vpn)
}

export const settingsText = (settings: MachineSettings): string => [settings.useLast ? 'used last' : '', settings.cpuLimit === undefined ? '' : `CPU limit ${settings.cpuLimit}%`, settings.vpnCheck ? `checks the VPN at ${settings.vpnCheck}` : ''].filter(Boolean).join(' · ')

export const withSettings = (settings: MachineSettings, load: MachineLoad): MachineLoad => ({ ...load, ...(settings.cpuLimit === undefined ? {} : { ceiling: settings.cpuLimit / 100 }), ...(settings.useLast ? { last: true } : {}) })
