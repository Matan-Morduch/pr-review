import { quietlyClosed, slackLinksOf } from '../src/work/quietClose.ts'
import { currentRun } from './claude.ts'
import { change, loadWork, removeAlert, runKey, stopWork } from './work.ts'

export const closeQuietly = async (id: string) => {
  const view = await loadWork(id)
  for (const team of [false, true]) if (currentRun(runKey(id, team))?.status === 'running') await stopWork(id, team)
  await change(id, (item) => quietlyClosed(item, new Date().toISOString()))
  for (const link of slackLinksOf(view.links)) await removeAlert({ link })
  return loadWork(id)
}
