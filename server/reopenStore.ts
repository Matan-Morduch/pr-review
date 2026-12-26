import path from 'node:path'
import { broughtBack, ended, NO_REOPENED, openEntries, type Reopened, type ReopenStore } from '../src/factory/reopen.ts'
import { serialized } from './serialized.ts'
import { DATA_DIR, readJson, writeJson } from './store.ts'

const FILE = path.join(DATA_DIR, 'reopened.json')
const KEEP = 300

export const readReopened = async (): Promise<ReopenStore> => ({ ...NO_REOPENED, ...((await readJson(FILE)) as Partial<ReopenStore> | null) })

export const changeReopened = (apply: (store: ReopenStore) => ReopenStore): Promise<void> =>
  serialized(FILE, async () => {
    const before = await readReopened()
    const after = apply(before)
    if (after !== before) await writeJson(FILE, { ...after, entries: after.entries.slice(-KEEP) })
  })

export const openReopened = async (): Promise<Reopened[]> => openEntries((await readReopened()).entries)

const lasting = (store: ReopenStore, ticket: string) => store.entries.some((entry) => entry.ticket === ticket && entry.endedAt === undefined)

export const closedAgain = (ticket: string, at: string): Promise<void> => changeReopened((store) => (lasting(store, ticket) ? { ...store, entries: ended(store.entries, ticket, at) } : store))

export const openedByYou = (ticket: string): Promise<void> => changeReopened((store) => (lasting(store, ticket) ? { ...store, entries: broughtBack(store.entries, ticket) } : store))
