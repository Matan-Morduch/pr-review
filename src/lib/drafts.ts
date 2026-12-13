import { useMemo, useSyncExternalStore } from 'react'

const STORAGE_KEY = 'pr-review.drafts'
const MAX_DRAFTS = 300

const read = (): Record<string, string> => {
  try {
    const stored: unknown = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? '{}')
    if (typeof stored !== 'object' || stored === null) return {}
    return Object.fromEntries(Object.entries(stored).filter((entry): entry is [string, string] => typeof entry[1] === 'string'))
  } catch {
    return {}
  }
}

let drafts: Record<string, string> | null = null
let openIds = ''
let justOpened: string | null = null
const listeners = new Set<() => void>()

const all = (): Record<string, string> => {
  if (drafts === null) {
    drafts = read()
    openIds = Object.keys(drafts).sort().join('\n')
  }
  return drafts
}

const store = (next: Record<string, string>) => {
  const kept = Object.entries(next).slice(-MAX_DRAFTS)
  drafts = Object.fromEntries(kept)
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(drafts))
  } catch {
    return
  } finally {
    const ids = Object.keys(drafts).sort().join('\n')
    if (ids !== openIds) {
      openIds = ids
      listeners.forEach((listener) => listener())
    }
  }
}

const scope = (): string => {
  try {
    return new URLSearchParams(window.location.search).get('pr') ?? ''
  } catch {
    return ''
  }
}

export const draftId = (...parts: (string | number)[]): string => [scope(), ...parts].join('|')

export const draftText = (id: string): string | null => all()[id] ?? null

export const writeDraft = (id: string, text: string) => {
  const { [id]: _previous, ...others } = all()
  store({ ...others, [id]: text })
}

export const openDraft = (id: string) => {
  justOpened = id
  if (!(id in all())) writeDraft(id, '')
}

export const closeDraft = (id: string) => {
  if (!(id in all())) return
  const { [id]: _closed, ...others } = all()
  store(others)
}

export const takeJustOpened = (id: string): boolean => {
  const wasJustOpened = justOpened === id
  if (wasJustOpened) justOpened = null
  return wasJustOpened
}

const OLD_CONSOLE = 'pr-review.console-drafts'

// Half-written messages from before the conversation had the same box as everything else.
export const takeOldConsoleDraft = (pr: string, id: string) => {
  try {
    const stored = JSON.parse(window.localStorage.getItem(OLD_CONSOLE) ?? '{}') as Record<string, unknown>
    const { [pr]: text, ...others } = stored
    if (typeof text !== 'string') return
    if (text.trim() && !draftText(id)) writeDraft(id, text)
    window.localStorage.setItem(OLD_CONSOLE, JSON.stringify(others))
  } catch {
    return
  }
}

const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

const snapshot = () => {
  all()
  return openIds
}

export const useOpenDrafts = (): ReadonlySet<string> => {
  const ids = useSyncExternalStore(subscribe, snapshot)
  return useMemo(() => new Set(ids ? ids.split('\n') : []), [ids])
}
