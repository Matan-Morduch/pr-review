import path from 'node:path'
import { serialized } from './serialized.ts'
import { DATA_DIR, readJson, writeJson } from './store.ts'
import type { Owner } from '../src/lib/owner.ts'

const CONFIG_FILE = path.join(DATA_DIR, 'config.json')
const OWNER_ONLY = 0o600

export interface Config {
  linearApiKey?: string
  qaCreators?: { id: string; name: string }[]
  owner?: Owner
}

export const readConfig = async (): Promise<Config> => ((await readJson(CONFIG_FILE)) as Config | null) ?? {}

// The file also holds the Linear key, so two changes at once must not write over each other.
export const changeConfig = (change: (config: Config) => Config): Promise<void> => serialized(CONFIG_FILE, async () => writeJson(CONFIG_FILE, change(await readConfig()), OWNER_ONLY))
