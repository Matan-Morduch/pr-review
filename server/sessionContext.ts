import { CONTEXT_WINDOW } from '../src/factory/context.ts'
import { UUID } from './claude.ts'
import { events } from './events.ts'
import { HttpError } from './store.ts'

export const sessionContext = async (session: string) => {
  if (!UUID.test(session)) throw new HttpError(400, 'This conversation does not exist')
  const last = (await events.all()).findLast((event) => event.type === 'run.finished' && event.data?.session === session && typeof event.data.context === 'number')
  return { context: (last?.data?.context as number | undefined) ?? null, window: CONTEXT_WINDOW, at: last?.at ?? null }
}
