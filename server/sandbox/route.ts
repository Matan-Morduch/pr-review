import { runTimerOnce } from '../timers.ts'
import { HttpError } from '../store.ts'

// GET tells a test script whether it may click; POST /sandbox/tick?name=merge-queue runs one timer now. Never on the live app.
export const sandboxRoute = async (method: string, url: URL): Promise<unknown> => {
  const sandbox = Boolean(process.env.PR_REVIEW_SANDBOX)
  if (url.pathname === '/sandbox' && method === 'GET') return { sandbox }
  if (!sandbox) throw new HttpError(403, 'Only in the sandbox')
  const name = url.searchParams.get('name') ?? ''
  if (url.pathname === '/sandbox/tick' && method === 'POST') {
    if (!(await runTimerOnce(name))) throw new HttpError(404, `No timer named ${name}`)
    return { ran: name }
  }
  throw new HttpError(404, 'Unknown sandbox route')
}
