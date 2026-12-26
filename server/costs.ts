import { events } from './events.ts'
import { allJobs } from './jobs.ts'
import { HttpError } from './store.ts'
import { listWork } from './work.ts'
import { aboutRun, type CostRow, costRows } from '../src/factory/runCost.ts'

const WEEK_MS = 7 * 24 * 60 * 60 * 1000

// What Claude cost this week and last week, for each ticket or pull request. The page puts them under their projects.
export const costsRoute = async (method: string): Promise<{ rows: CostRow[] }> => {
  if (method !== 'GET') throw new HttpError(404, 'Unknown costs route')
  const now = Date.now()
  const [all, jobs, { items }] = await Promise.all([events.all(), allJobs(), listWork(true)])
  const ticketOfJob = new Map(jobs.map((job) => [job.id, job.ticket]))
  const ticketOfWork = new Map(items.map((item) => [item.id, item.ticket]))
  const weeks = { before: new Date(now - 2 * WEEK_MS).toISOString(), from: new Date(now - WEEK_MS).toISOString(), to: new Date(now + 1).toISOString() }
  return { rows: costRows(all, weeks, (key) => aboutRun(key, { job: (id) => ticketOfJob.get(id), work: (id) => ticketOfWork.get(id) })) }
}
