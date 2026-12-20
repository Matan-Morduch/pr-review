import { HttpError } from './store.ts'
import { e2eReadiness, queueTestidRequest, readE2ePlan } from './featureE2e.ts'
import { changeResult, findJob, listJobs } from './jobs.ts'

const indexes = (value: unknown): number[] => (Array.isArray(value) ? value.filter((entry): entry is number => Number.isInteger(entry)) : [])

export const e2eRoute = async (url: URL, method: string, body: () => Promise<Record<string, unknown>>): Promise<unknown> => {
  if (url.pathname === '/e2e/readiness' && method === 'GET') return e2eReadiness(url.searchParams.get('machine') || undefined, url.searchParams.get('fresh') === '1', url.searchParams.get('ticket') ?? undefined)
  if (url.pathname === '/e2e/plan' && method === 'GET') return readE2ePlan(await findJob(url.searchParams.get('job') ?? ''))
  if (url.pathname === '/e2e/testid' && method === 'POST') {
    const asked = await body()
    const job = await findJob(typeof asked.job === 'string' ? asked.job : '')
    const index = typeof asked.index === 'number' ? asked.index : -1
    const { pr } = await queueTestidRequest(job, index)
    await changeResult(job.id, (result) => ({ ...result, requested: [...new Set([...indexes(result.requested), index])] }))
    return { pr, ...(await listJobs(job.ticket)) }
  }
  throw new HttpError(404, 'Not found')
}
