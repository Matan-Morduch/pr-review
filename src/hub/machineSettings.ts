import type { MachineLoad } from './machinePick'

export interface MachineSettings {
  // Work goes here only when every other machine is full or down.
  useLast?: true
  // Percent of CPU: no new work starts at or above it.
  cpuLimit?: number
}

export interface StoredMachine extends MachineSettings {
  id: string
  name: string
  host: string
  account?: 'team'
}

const MIN_LIMIT = 10
const MAX_LIMIT = 100

const isLimit = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value) && value >= MIN_LIMIT && value <= MAX_LIMIT

const pick = (useLast: unknown, cpuLimit: unknown): MachineSettings => ({ ...(useLast === true ? { useLast: true as const } : {}), ...(isLimit(cpuLimit) ? { cpuLimit } : {}) })

export const machineFrom = (raw: unknown): StoredMachine | null => {
  const value = raw as Partial<Record<keyof StoredMachine, unknown>> | null
  if (typeof value !== 'object' || value === null || typeof value.id !== 'string' || typeof value.name !== 'string' || typeof value.host !== 'string') return null
  return { id: value.id, name: value.name, host: value.host, ...(value.account === 'team' ? { account: 'team' as const } : {}), ...pick(value.useLast, value.cpuLimit) }
}

export class SettingsError extends Error {}

export const settingsFrom = (body: Record<string, unknown>): MachineSettings => {
  const raw = body.cpuLimit
  const limit = raw === null || raw === undefined || raw === '' ? undefined : Number(raw)
  if (limit !== undefined && !isLimit(limit)) throw new SettingsError(`The CPU limit must be a whole number between ${MIN_LIMIT} and ${MAX_LIMIT}`)
  return pick(body.useLast, limit)
}

export const settingsText = (settings: MachineSettings): string => [settings.useLast ? 'used last' : '', settings.cpuLimit === undefined ? '' : `CPU limit ${settings.cpuLimit}%`].filter(Boolean).join(' · ')

export const withSettings = (settings: MachineSettings, load: MachineLoad): MachineLoad => ({ ...load, ...(settings.cpuLimit === undefined ? {} : { ceiling: settings.cpuLimit / 100 }), ...(settings.useLast ? { last: true } : {}) })
