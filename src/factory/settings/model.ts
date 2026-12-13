import { type ClickKeys, readClickKeys } from '../../lib/clickKeys'
import { readChoices, type ShortcutChoices } from '../../lib/shortcuts'
import { type QuietHours, readQuietHours } from '../quietHours'
import { readReviewSettings, type ReviewSettings } from '../reviewSettings'

// The settings every browser used to keep for itself.
export interface Prefs extends ClickKeys {
  typesFirst: boolean
  shortcuts: ShortcutChoices
}

export interface SharedSettings extends Prefs {
  macNotifications: boolean
  quietHours: QuietHours
  review: ReviewSettings
}

export const SETTINGS_VERSION = 1

export interface StoredSettings {
  version: number
  // Goes up with every save, so a window with old values cannot overwrite newer ones.
  revision: number
  // Null until a device opened the new Settings and brought its own.
  importedAt: string | null
  values: SharedSettings
}

const asObject = (value: unknown): Record<string, unknown> => (typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {})

export const readPrefs = (value: unknown): Prefs => {
  const given = asObject(value)
  return { typesFirst: given.typesFirst === true, ...readClickKeys(given), shortcuts: readChoices(given) }
}

export const readShared = (value: unknown): SharedSettings => {
  const given = asObject(value)
  return { ...readPrefs(given), macNotifications: given.macNotifications !== false, quietHours: readQuietHours(given.quietHours), review: readReviewSettings(given.review) }
}

export const readStored = (value: unknown): StoredSettings => {
  const given = asObject(value)
  return {
    version: SETTINGS_VERSION,
    revision: typeof given.revision === 'number' && Number.isInteger(given.revision) && given.revision > 0 ? given.revision : 0,
    importedAt: typeof given.importedAt === 'string' ? given.importedAt : null,
    values: readShared(given.values),
  }
}

const sorted = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(sorted)
  return typeof value === 'object' && value !== null
    ? Object.fromEntries(
        Object.entries(value)
          .sort(([left], [right]) => (left < right ? -1 : 1))
          .map(([key, entry]) => [key, sorted(entry)]),
      )
    : value
}
const same = (left: unknown, right: unknown): boolean => JSON.stringify(sorted(left)) === JSON.stringify(sorted(right))

const NAMES: Partial<Record<keyof SharedSettings, string>> = {
  typesFirst: 'Types: approve last must be on or off',
  drillKey: 'Pick a click from the list',
  usesKey: 'The two clicks must be different, from the list',
  macNotifications: 'Notifications must be on or off',
  quietHours: 'Quiet hours need two times like 20:00 and 08:00',
  review: 'Every never-fold rule needs a name and at least one path',
}

// A tab from before a setting existed does not know it, so what it leaves out stays as it was. Unknown shortcuts are dropped for the same reason.
export const mergeShared = (before: SharedSettings, given: unknown): { values: SharedSettings } | { problem: string } => {
  const merged = { ...before, ...asObject(given) }
  const values = readShared(merged)
  const wrong = (Object.keys(NAMES) as (keyof SharedSettings)[]).find((key) => !same(merged[key], values[key]))
  return wrong ? { problem: NAMES[wrong] ?? 'Not a setting' } : { values }
}

export const prefsOf = ({ typesFirst, drillKey, usesKey, shortcuts }: Prefs): Prefs => ({ typesFirst, drillKey, usesKey, shortcuts })
export const samePrefs = (left: Prefs, right: Prefs): boolean => same(prefsOf(left), prefsOf(right))
const UNTOUCHED = readPrefs({})

export type Link = 'import' | 'choose' | 'linked'

// A browser where nothing was ever changed has nothing to lose, so it takes the server's settings without a question.
export const linkOf = (stored: StoredSettings, mine: Prefs, linkedBefore: boolean): Link =>
  stored.importedAt === null ? 'import' : linkedBefore || samePrefs(mine, stored.values) || samePrefs(mine, UNTOUCHED) ? 'linked' : 'choose'
