import { AsyncLocalStorage } from 'node:async_hooks'
import type { Actor } from '../src/factory/events.ts'

// Who caused what runs now: a click (an HTTP request) or the app itself (a timer, or the end of a run).
const store = new AsyncLocalStorage<Actor>()

export const currentActor = (): Actor => store.getStore() ?? 'app'
export const actingAs = <T>(actor: Actor, work: () => T): T => store.run(actor, work)
