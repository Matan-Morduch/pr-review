import path from 'node:path'
import { DATA_DIR, readJson, writeJson } from './store.ts'
import { cleanNames } from '../src/hub/names.ts'

const FILE = path.join(DATA_DIR, 'names.json')

export const loadNames = async () => ({ items: cleanNames(((await readJson(FILE)) as { items?: unknown } | null)?.items) })

export const saveNames = async (body: Record<string, unknown>) => {
  const items = cleanNames(body.items)
  await writeJson(FILE, { items })
  return { items }
}
