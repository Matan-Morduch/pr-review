import { useCallback, useSyncExternalStore } from 'react'
import { prefsOf, type Prefs, readPrefs, type SharedSettings, type StoredSettings } from '../factory/settings/model'
import { type ClickAction, type ClickKey, withClickKey } from './clickKeys'
import { clearNotice, setNotice } from './notices'
import { createSettingsSync, StaleSettings } from './settingsSync'
import { type Combo, comboLabel, comboMatches, comboOf, type KeyPress, type ShortcutChoices, type ShortcutId, worksWhileTyping } from './shortcuts'

export { type ClickAction, type ClickKey, CLICK_KEYS, withClickKey } from './clickKeys'

const CLICK_MODIFIERS: Record<ClickKey, { meta: boolean; alt: boolean; shift: boolean }> = {
  meta: { meta: true, alt: false, shift: false },
  alt: { meta: false, alt: true, shift: false },
  shift: { meta: false, alt: false, shift: true },
  metaAlt: { meta: true, alt: true, shift: false },
  metaShift: { meta: true, alt: false, shift: true },
}

interface Modifiers {
  metaKey: boolean
  ctrlKey: boolean
  altKey: boolean
  shiftKey: boolean
}

export const clickMatches = (key: ClickKey, event: Modifiers): boolean => {
  const wanted = CLICK_MODIFIERS[key]
  return (event.metaKey || event.ctrlKey) === wanted.meta && event.altKey === wanted.alt && event.shiftKey === wanted.shift
}

export const TEXT_SIZES = [
  { id: 'all', title: 'Everything', text: 'Scales all text in the app. The sizes below multiply on top of it.' },
  { id: 'code', title: 'Code', text: 'Diff lines, line numbers and hunk headers.' },
  { id: 'comments', title: 'Comments and answers on the code', text: 'Your comments, questions, Claude answers, explanations and the field table.' },
  { id: 'console', title: 'Console', text: 'Every Claude chat: the PR console, the side-panel chat on work pages, agents, the orchestrator, Improve and bug chats, and any answer in full screen.' },
  { id: 'side', title: 'Side panels', text: 'File tree, review steps and the projects drawer.' },
  { id: 'popup', title: 'Bug pop-up', text: 'The full-size view of a bug on the project board, with the answers Claude wrote.' },
  { id: 'explain', title: 'Explain diff page', text: 'The generated explanation page. Zooms the whole page, pictures included.' },
] as const

export type TextSizeId = (typeof TEXT_SIZES)[number]['id']
export type TextSizes = Record<TextSizeId, number>

export const TEXT_SIZE_MIN = 70
export const TEXT_SIZE_MAX = 200
export const TEXT_SIZE_STEP = 5

const DEFAULT_TEXT_SIZES: TextSizes = { all: 100, code: 100, comments: 100, console: 100, side: 100, popup: 100, explain: 100 }

export const clampTextSize = (value: unknown): number =>
  typeof value === 'number' && Number.isFinite(value) ? Math.min(TEXT_SIZE_MAX, Math.max(TEXT_SIZE_MIN, Math.round(value / TEXT_SIZE_STEP) * TEXT_SIZE_STEP)) : 100

export const readTextSizes = (stored: unknown): TextSizes => {
  const saved = typeof stored === 'object' && stored !== null ? (stored as Record<string, unknown>) : {}
  return Object.fromEntries(TEXT_SIZES.map(({ id }) => [id, clampTextSize(saved[id])])) as TextSizes
}

const applyTextSizes = (sizes: TextSizes) => {
  if (typeof document === 'undefined') return
  for (const { id } of TEXT_SIZES) document.documentElement.style.setProperty(`--fs-${id}`, String(sizes[id] / 100))
}

export interface Settings extends Prefs {
  textSizes: TextSizes
}

export type FlagKey = 'typesFirst'

export interface SettingInfo {
  key: FlagKey
  title: string
  description: string
  note: string
}

export const SETTINGS: SettingInfo[] = [
  {
    key: 'typesFirst',
    title: 'Types: approve last',
    description:
      'A changed struct gets its own step after the code that uses it, so you judge the whole declaration once every field has been seen in use. That step has an on-demand field table. Clone, builders and other plumbing move to the end.',
    note: 'Takes effect the next time you generate the review order.',
  },
]

const STORAGE_KEY = 'pr-review.settings'

const read = (): Settings => {
  try {
    const stored = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? '{}') as Record<string, unknown>
    return { textSizes: readTextSizes(stored.textSizes), ...readPrefs(stored) }
  } catch {
    return { textSizes: DEFAULT_TEXT_SIZES, ...readPrefs({}) }
  }
}

const write = (settings: Settings) => {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(settings))
  } catch {
    return
  }
}

let shared: Settings | null = null
const listeners = new Set<() => void>()
const current = (): Settings => {
  if (shared === null) {
    shared = read()
    applyTextSizes(shared.textSizes)
  }
  return shared
}
const change = (next: (settings: Settings) => Settings) => {
  shared = next(current())
  write(shared)
  applyTextSizes(shared.textSizes)
  listeners.forEach((listener) => listener())
}
const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export const setTextSize = (id: TextSizeId, percent: number) =>
  change((settings) => ({ ...settings, textSizes: { ...settings.textSizes, [id]: clampTextSize(percent) } }))

export const resetTextSizes = () => change((settings) => ({ ...settings, textSizes: DEFAULT_TEXT_SIZES }))

const LINKED_KEY = 'pr-review.settings-shared'
const FAILED_NOTICE = 'settings-not-saved'

const settingsApi = async (body?: unknown): Promise<StoredSettings> => {
  const response = await fetch('/api/settings', body === undefined ? undefined : { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  const answer = (await response.json().catch(() => ({}))) as StoredSettings & { error?: string }
  if (response.status === 409) throw new StaleSettings(answer.error)
  if (!response.ok) throw new Error(answer.error ?? `The server answered ${response.status}`)
  return answer
}

const sync = createSettingsSync({
  load: () => settingsApi(),
  save: (revision, values) => settingsApi({ revision, values }),
  linkedBefore: () => window.localStorage.getItem(LINKED_KEY) !== null,
  rememberLinked: () => window.localStorage.setItem(LINKED_KEY, '1'),
  mine: () => prefsOf(current()),
  adopt: (prefs) => change((settings) => ({ ...settings, ...prefs })),
  failed: (message) => (message ? setNotice({ id: FAILED_NOTICE, level: 'warning', title: 'Your settings were not saved on the server', text: message }) : clearNotice(FAILED_NOTICE)),
})

export const startSettingsSync = () => {
  const pull = () => document.visibilityState === 'visible' && void sync.pull()
  pull()
  document.addEventListener('visibilitychange', pull)
}

export const useSharedSettings = () => ({ ...useSyncExternalStore(sync.subscribe, sync.state), pull: sync.pull, useMine: sync.useMine, importMine: sync.importMine, keepServer: sync.keepServer })
export const changeShared = (edit: (values: SharedSettings) => SharedSettings): Promise<boolean> => sync.change(edit)

const changePrefs = (edit: (prefs: Prefs) => Prefs): Promise<boolean> => {
  change((settings) => ({ ...settings, ...edit(prefsOf(settings)) }))
  return sync.changePrefs(edit)
}

const changeShortcuts = (edit: (shortcuts: ShortcutChoices) => ShortcutChoices) => changePrefs((prefs) => ({ ...prefs, shortcuts: edit(prefs.shortcuts) }))

export const setShortcut = (id: ShortcutId, keys: Combo | null) => changeShortcuts((shortcuts) => ({ ...shortcuts, [id]: keys }))

export const resetShortcut = (id: ShortcutId) => changeShortcuts((shortcuts) => Object.fromEntries(Object.entries(shortcuts).filter(([key]) => key !== id)))

export const resetShortcuts = () => changeShortcuts(() => ({}))

export const setFlag = (key: FlagKey, on: boolean) => changePrefs((prefs) => ({ ...prefs, [key]: on }))

export const setClickKey = (action: ClickAction, key: ClickKey) => changePrefs((prefs) => withClickKey(prefs, action, key))

const isTextField = (target: EventTarget | null) =>
  (typeof HTMLInputElement !== 'undefined' && target instanceof HTMLInputElement) ||
  (typeof HTMLTextAreaElement !== 'undefined' && target instanceof HTMLTextAreaElement)

export const keysOf = (id: ShortcutId): Combo | null => comboOf(current().shortcuts, id)

export const keyPressed = (id: ShortcutId, event: KeyPress & { target?: EventTarget | null }, whileTyping: 'never' | 'withModifier' | 'always' = 'withModifier'): boolean => {
  const keys = keysOf(id)
  if (!comboMatches(keys, event)) return false
  if (whileTyping === 'always' || !isTextField(event.target ?? null)) return true
  return whileTyping === 'withModifier' && worksWhileTyping(keys)
}

export const keyLabel = (id: ShortcutId): string => comboLabel(keysOf(id))

export const keyHint = (...ids: ShortcutId[]): string => {
  const labels = ids.filter((id) => keysOf(id) !== null).map(keyLabel)
  return labels.length === 0 ? '' : ` (${[...new Set(labels)].join(' or ')})`
}

export const useSettings = () => {
  const settings = useSyncExternalStore(subscribe, current)
  const toggle = useCallback((key: FlagKey) => void setFlag(key, !current()[key]), [])
  return { settings, toggle, setClickKey }
}
