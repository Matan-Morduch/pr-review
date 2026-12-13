export const CLICK_KEYS = {
  meta: '⌘ click',
  alt: '⌥ click',
  shift: '⇧ click',
  metaAlt: '⌥⌘ click',
  metaShift: '⇧⌘ click',
} as const

export type ClickKey = keyof typeof CLICK_KEYS
export type ClickAction = 'drillKey' | 'usesKey'
export type ClickKeys = Record<ClickAction, ClickKey>

const isClickKey = (value: unknown): value is ClickKey => typeof value === 'string' && Object.hasOwn(CLICK_KEYS, value)

// The two actions can never share one click, so the second gives way.
export const readClickKeys = (stored: Partial<Record<ClickAction, unknown>>): ClickKeys => {
  const drillKey = isClickKey(stored.drillKey) ? stored.drillKey : 'meta'
  const usesKey = isClickKey(stored.usesKey) && stored.usesKey !== drillKey ? stored.usesKey : drillKey === 'alt' ? 'meta' : 'alt'
  return { drillKey, usesKey }
}

export const withClickKey = <T extends ClickKeys>(settings: T, action: ClickAction, key: ClickKey): T => {
  const other: ClickAction = action === 'drillKey' ? 'usesKey' : 'drillKey'
  return { ...settings, [action]: key, [other]: settings[other] === key ? settings[action] : settings[other] }
}
