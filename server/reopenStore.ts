import path from 'node:path'
import { ended, NO_REOPENED, openEntries, type Reopened, type ReopenStore } from '../src/factory/reopen.ts'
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

export const closedAgain = (ticket: string): Promise<void> => changeReopened((store) => (openEntries(store.entries).some((entry) => entry.ticket === ticket) ? { ...store, entries: ended(store.entries, ticket, new Date().toISOString()) } : store))
