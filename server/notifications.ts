import { enteredOf, type Notifications, notificationsOf, ONCE_IN_MS } from '../src/factory/notify.ts'
import { events } from './events.ts'
import { loadInbox } from './inbox.ts'
import { sharedSettings } from './settings.ts'

const MAX_VIEWING = 500

// The Mac menu bar asks this every half minute. What became blocked during this very reading is told on the next one.
export const notifications = async (params: URLSearchParams): Promise<Notifications> => {
  const [inbox, settings] = await Promise.all([loadInbox(), sharedSettings()])
  // Taken before the log is read: reading waits for what is being written, so nothing up to this moment is missed.
  const now = Date.now()
  const asked = Date.parse(params.get('since') ?? '')
  const since = Number.isNaN(asked) ? null : Math.min(asked, now)
  const after = (since ?? now) - 6 * ONCE_IN_MS
  const log = await events.select({ types: ['blocked.entered'], since: new Date(after).toISOString(), limit: 1000 })
  return notificationsOf({
    blocked: inbox.blocked,
    entered: enteredOf(log, after),
    since,
    now,
    viewing: params.get('viewing')?.slice(0, MAX_VIEWING) ?? null,
    on: settings.macNotifications,
    quietHours: settings.quietHours,
  })
}
