import path from 'node:path'
import { isPriority, type Priorities, withPriority } from '../src/hub/priority.ts'
import { DATA_DIR, HttpError, readJson, writeJson } from './store.ts'

const FILE = path.join(DATA_DIR, 'priorities.json')

export const readPriorities = async (): Promise<Priorities> => {
  const stored = ((await readJson(FILE)) as { projects?: unknown } | null)?.projects
  return typeof stored === 'object' && stored !== null ? Object.fromEntries(Object.entries(stored).filter((entry): entry is [string, Priorities[string]] => isPriority(entry[1]))) : {}
}

let writing: Promise<unknown> = Promise.resolve()

export const savePriority = (ticket: string, priority: unknown): Promise<void> => {
  if (!isPriority(priority)) throw new HttpError(400, 'Choose high, normal or low')
  const next = writing.then(async () => writeJson(FILE, { projects: withPriority(await readPriorities(), ticket, priority) }))
  writing = next.catch(() => undefined)
  return next.then(() => undefined)
}
