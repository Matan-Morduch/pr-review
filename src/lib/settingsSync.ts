import { type Link, linkOf, type Prefs, prefsOf, type SharedSettings, type StoredSettings } from '../factory/settings/model'

export class StaleSettings extends Error {}

export interface SyncDeps {
  load: () => Promise<StoredSettings>
  // Rejects with StaleSettings when the server has a newer revision.
  save: (revision: number, values: SharedSettings) => Promise<StoredSettings>
  linkedBefore: () => boolean
  rememberLinked: () => void
  mine: () => Prefs
  adopt: (prefs: Prefs) => void
  failed: (message: string | null) => void
}

export interface SyncState {
  link: Link | 'unknown'
  values: SharedSettings | null
  error: string | null
}

type Edit = (values: SharedSettings) => SharedSettings

const MAX_TRIES = 4
const messageOf = (failure: unknown) => (failure instanceof Error ? failure.message : String(failure))

export const createSettingsSync = (deps: SyncDeps) => {
  let server: StoredSettings | null = null
  let link: SyncState['link'] = 'unknown'
  let error: string | null = null
  let pending: Edit[] = []
  let importing: Promise<void> | null = null
  let queue: Promise<unknown> = Promise.resolve()
  let state: SyncState = { link, values: null, error }
  const listeners = new Set<() => void>()

  const publish = () => {
    const values = server ? pending.reduce((shown, edit) => edit(shown), server.values) : null
    state = { link, values, error }
    if (values && link === 'linked') deps.adopt(prefsOf(values))
    listeners.forEach((listener) => listener())
  }

  const take = (stored: StoredSettings) => {
    if (!server || stored.revision >= server.revision || stored.importedAt === null) server = stored
    // A tab that is linked stays linked, so its own unsaved edit never turns into a question.
    if (link !== 'linked' || stored.importedAt === null) link = linkOf(stored, deps.mine(), deps.linkedBefore())
    if (link === 'linked') deps.rememberLinked()
  }

  const fail = (message: string | null) => {
    error = message
    deps.failed(message)
  }

  const pull = async (): Promise<void> => {
    try {
      take(await deps.load())
    } catch (failure) {
      if (!server) error = messageOf(failure)
      publish()
      return
    }
    error = null
    publish()
  }

  const saveNow = async (edit: Edit): Promise<void> => {
    for (let tries = 1; ; tries += 1) {
      const base = server ?? (await deps.load())
      try {
        server = await deps.save(base.revision, edit(base.values))
        return
      } catch (failure) {
        if (!(failure instanceof StaleSettings) || tries >= MAX_TRIES) throw failure
        server = await deps.load()
      }
    }
  }

  const change = (edit: Edit): Promise<boolean> => {
    pending = [...pending, edit]
    publish()
    const work = queue.then(async () => {
      try {
        await saveNow(edit)
        fail(null)
        return true
      } catch (failure) {
        fail(`Not saved: ${messageOf(failure)}`)
        return false
      } finally {
        pending = pending.filter((one) => one !== edit)
        publish()
      }
    })
    queue = work
    return work
  }

  const linkNow = () => {
    link = 'linked'
    deps.rememberLinked()
  }

  const useMine = async (): Promise<boolean> => {
    const mine = deps.mine()
    const saved = await change((values) => ({ ...values, ...mine }))
    if (saved) linkNow()
    publish()
    return saved
  }

  // Never tried again on newer values: when another device was first, this one is asked instead.
  const importNow = async (extra: Partial<SharedSettings>): Promise<void> => {
    if (!server || link !== 'import') return
    try {
      take(await deps.save(server.revision, { ...server.values, ...deps.mine(), ...extra }))
      fail(null)
      publish()
    } catch (failure) {
      if (failure instanceof StaleSettings) return pull()
      fail(`Not saved: ${messageOf(failure)}`)
      publish()
    }
  }

  return {
    pull,
    change,
    useMine,
    importMine: (extra: Partial<SharedSettings> = {}): Promise<void> => (importing ??= importNow(extra).finally(() => (importing = null))),
    keepServer: () => {
      linkNow()
      publish()
    },
    // An old page's change goes to the server only once this browser shares its settings.
    changePrefs: (edit: (prefs: Prefs) => Prefs): Promise<boolean> => (link === 'linked' || (link === 'unknown' && deps.linkedBefore()) ? change((values) => ({ ...values, ...edit(prefsOf(values)) })) : Promise.resolve(true)),
    state: () => state,
    subscribe: (listener: () => void) => {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
  }
}
