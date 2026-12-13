import { describe, expect, it } from 'vitest'
import { mergeShared, type Prefs, readPrefs, readStored, type SharedSettings, type StoredSettings } from '../factory/settings/model'
import { createSettingsSync, StaleSettings } from './settingsSync'

const key = { code: 'KeyP', meta: false, ctrl: false, alt: false, shift: false }

const fakeServer = () => {
  let stored = readStored(null)
  const state = { down: false }
  return {
    state,
    stored: () => stored,
    load: async (): Promise<StoredSettings> => {
      if (state.down) throw new Error('no answer')
      return structuredClone(stored)
    },
    save: async (revision: number, values: SharedSettings): Promise<StoredSettings> => {
      if (state.down) throw new Error('no answer')
      if (revision !== stored.revision) throw new StaleSettings()
      const merged = mergeShared(stored.values, values)
      if ('problem' in merged) throw new Error(merged.problem)
      stored = { ...stored, revision: stored.revision + 1, importedAt: stored.importedAt ?? 'now', values: merged.values }
      return structuredClone(stored)
    },
  }
}

const device = (server: ReturnType<typeof fakeServer>, start: unknown = {}, linked = false) => {
  const here = { prefs: readPrefs(start), linked, failures: [] as (string | null)[] }
  const sync = createSettingsSync({
    load: server.load,
    save: server.save,
    linkedBefore: () => here.linked,
    rememberLinked: () => void (here.linked = true),
    mine: () => here.prefs,
    adopt: (prefs: Prefs) => void (here.prefs = prefs),
    failed: (message) => void here.failures.push(message),
  })
  return { here, sync }
}

describe('settings shared through the server', () => {
  it('the first device brings its own, a fresh one takes them without a question', async () => {
    const server = fakeServer()
    const first = device(server, { typesFirst: true, shortcuts: { nextStep: key } })
    await first.sync.pull()
    expect(first.sync.state().link).toBe('import')
    await first.sync.importMine()
    expect(first.sync.state().link).toBe('linked')
    expect(server.stored().values).toMatchObject({ typesFirst: true, shortcuts: { nextStep: key } })
    const fresh = device(server)
    await fresh.sync.pull()
    expect(fresh.sync.state().link).toBe('linked')
    expect(fresh.here.prefs.typesFirst).toBe(true)
  })

  it('a device with other values keeps them until it is asked, once', async () => {
    const server = fakeServer()
    const first = device(server, { typesFirst: true })
    await first.sync.pull()
    await first.sync.importMine()
    const other = device(server, { drillKey: 'shift' })
    await other.sync.pull()
    expect(other.sync.state().link).toBe('choose')
    expect(other.here.prefs.drillKey).toBe('shift')
    await other.sync.changePrefs((prefs) => ({ ...prefs, typesFirst: false }))
    expect(server.stored().values.typesFirst).toBe(true)
    other.sync.keepServer()
    expect(other.here.prefs).toMatchObject({ drillKey: 'meta', typesFirst: true })
    const again = device(server, { drillKey: 'shift' }, true)
    await again.sync.pull()
    expect(again.sync.state().link).toBe('linked')
  })

  it('using this device\'s settings leaves what only the server has', async () => {
    const server = fakeServer()
    const first = device(server)
    await first.sync.pull()
    await first.sync.importMine()
    await first.sync.change((values) => ({ ...values, macNotifications: false }))
    const other = device(server, { drillKey: 'shift' })
    await other.sync.pull()
    await other.sync.useMine()
    expect(server.stored().values).toMatchObject({ drillKey: 'shift', macNotifications: false })
    expect(other.sync.state().link).toBe('linked')
  })

  it('two devices importing at once: the second is asked', async () => {
    const server = fakeServer()
    const [first, second] = [device(server, { typesFirst: true }), device(server, { drillKey: 'shift' })]
    await Promise.all([first.sync.pull(), second.sync.pull()])
    await Promise.all([first.sync.importMine(), second.sync.importMine()])
    expect(server.stored().values).toMatchObject({ typesFirst: true, drillKey: 'meta' })
    expect(second.sync.state().link).toBe('choose')
  })

  it('a window with old values does not undo a newer change', async () => {
    const server = fakeServer()
    const [left, right] = [device(server), device(server)]
    await left.sync.pull()
    await left.sync.importMine()
    await right.sync.pull()
    await left.sync.changePrefs((prefs) => ({ ...prefs, typesFirst: true }))
    await right.sync.changePrefs((prefs) => ({ ...prefs, shortcuts: { nextStep: null } }))
    expect(server.stored().values).toMatchObject({ typesFirst: true, shortcuts: { nextStep: null } })
    expect(right.here.prefs.typesFirst).toBe(true)
  })

  it('shows a change at once and takes it back when it could not be saved', async () => {
    const server = fakeServer()
    const { here, sync } = device(server)
    await sync.pull()
    await sync.importMine()
    server.state.down = true
    const saving = sync.changePrefs((prefs) => ({ ...prefs, typesFirst: true }))
    expect(here.prefs.typesFirst).toBe(true)
    expect(await saving).toBe(false)
    expect(here.prefs.typesFirst).toBe(false)
    expect(sync.state().error).toContain('no answer')
  })

  it('a linked device that starts without the server still saves its first change', async () => {
    const server = fakeServer()
    const first = device(server)
    await first.sync.pull()
    await first.sync.importMine()
    server.state.down = true
    const { sync } = device(server, {}, true)
    await sync.pull()
    server.state.down = false
    expect(await sync.changePrefs((prefs) => ({ ...prefs, typesFirst: true }))).toBe(true)
    expect(server.stored().values.typesFirst).toBe(true)
  })
})
