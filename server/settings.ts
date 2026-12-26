import path from 'node:path'
import { mergeShared, readStored, type SharedSettings, type StoredSettings } from '../src/factory/settings/model.ts'
import type { ReviewSettings } from '../src/factory/reviewSettings.ts'
import { archiveProject, projectSettings, restoreArchived, saveProjectSettings } from './projectSettings.ts'
import { alertChannelsView, saveAlertChannels } from './alertChannels.ts'
import { mutedSubjects, unmuteSubject } from './inbox.ts'
import { DATA_DIR, HttpError, readJson, writeJson } from './store.ts'

const FILE = path.join(DATA_DIR, 'settings.json')

export const loadSettings = async (): Promise<StoredSettings> => readStored(await readJson(FILE))
export const sharedSettings = async (): Promise<SharedSettings> => (await loadSettings()).values
export const reviewSettings = async (): Promise<ReviewSettings> => (await sharedSettings()).review

let writing: Promise<unknown> = Promise.resolve()

export const saveSettings = (body: Record<string, unknown>): Promise<StoredSettings> => {
  const next = writing.then(async () => {
    const before = await loadSettings()
    if (body.revision !== before.revision) throw new HttpError(409, 'The settings were changed on another device meanwhile')
    const merged = mergeShared(before.values, body.values)
    if ('problem' in merged) throw new HttpError(400, merged.problem)
    const now = new Date().toISOString()
    const stored: StoredSettings = { ...before, revision: before.revision + 1, importedAt: before.importedAt ?? now, values: merged.values }
    await writeJson(FILE, { ...stored, savedAt: now })
    return stored
  })
  writing = next.catch(() => undefined)
  return next
}

export const settingsRoute = async (method: string, url: URL, body: () => Promise<Record<string, unknown>>): Promise<unknown> => {
  if (url.pathname === '/settings' && method === 'GET') return loadSettings()
  if (url.pathname === '/settings' && method === 'PUT') return saveSettings(await body())
  if (url.pathname === '/settings/projects' && method === 'GET') return projectSettings()
  if (url.pathname === '/settings/projects' && method === 'PUT') return saveProjectSettings(url.searchParams.get('ticket'), await body())
  if (url.pathname === '/settings/projects/archive' && method === 'POST') return archiveProject((await body()).ticket)
  if (url.pathname === '/settings/projects/restore' && method === 'POST') return restoreArchived((await body()).ticket)
  if (url.pathname === '/settings/alert-channels' && method === 'GET') return alertChannelsView()
  if (url.pathname === '/settings/alert-channels' && method === 'PUT') return saveAlertChannels(await body())
  if (url.pathname === '/settings/muted' && method === 'GET') return { muted: await mutedSubjects() }
  if (url.pathname === '/settings/muted' && method === 'DELETE') return { muted: await unmuteSubject(url.searchParams.get('item')) }
  throw new HttpError(404, 'Unknown settings route')
}
