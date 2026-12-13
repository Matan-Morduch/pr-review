import { quietlyClosed, slackLinksOf } from '../src/work/quietClose.ts'
import { currentRun } from './claude.ts'
import { HttpError } from './store.ts'
import { change, loadWork, removeAlert, runKey } from './work.ts'

export const closeQuietly = async (id: string) => {
  const view = await loadWork(id)
  if (currentRun(runKey(id, false))?.status === 'running') throw new HttpError(409, 'Claude is still working on it; stop it first')
  await change(id, (item) => quietlyClosed(item, new Date().toISOString()))
  for (const link of slackLinksOf(view.links)) await removeAlert({ link })
  return loadWork(id)
}
