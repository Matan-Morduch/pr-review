import { snoozesEnded } from '../src/hub/snooze.ts'
import { deskMarks } from './desk.ts'
import { keepHerdrAgents } from './herdrAgents.ts'
import { loadHub } from './hub.ts'
import { inboxSnoozes, loadInbox } from './inbox.ts'
import { machineStatuses } from './machines.ts'
import { registerTimer } from './timers.ts'
import { bump, somebodyLooks } from './topics.ts'

// GitHub, Linear and the machines tell the app nothing by themselves, so the server asks while somebody looks.
const HUB_MS = 120_000
const MACHINES_MS = 10_000
const MACHINES_WELL_MS = 60_000
const HERDR_MS = 20_000
const SNOOZE_MS = 30_000
const INBOX_MS = 30_000

registerTimer({ name: 'hub-watch', label: 'Pull requests and tickets', everyMs: HUB_MS, safety: 'outward', run: () => (somebodyLooks() ? loadHub(false) : undefined) })

let machinesAt = 0
let machinesWell = true
let lastMachines = ''
registerTimer({
  name: 'machine-watch',
  label: 'Machines',
  everyMs: MACHINES_MS,
  safety: 'outward',
  run: async () => {
    if (!somebodyLooks() || (machinesWell && Date.now() - machinesAt < MACHINES_WELL_MS - 1000)) return
    machinesAt = Date.now()
    const { statuses, notices } = await machineStatuses(!machinesWell)
    machinesWell = statuses.every((status) => status.state === 'ok')
    const now = JSON.stringify([statuses.map(({ id, state, detail }) => [id, state, detail]), notices])
    if (now !== lastMachines) bump('machines')
    lastMachines = now
  },
})

registerTimer({ name: 'herdr-watch', label: 'Claude in terminals on the machines', everyMs: HERDR_MS, safety: 'outward', run: () => (somebodyLooks() ? keepHerdrAgents() : undefined) })

let snoozeAt = Date.now()
registerTimer({
  name: 'snooze-watch',
  label: 'Snoozed things that come back',
  everyMs: SNOOZE_MS,
  safety: 'harmless',
  run: async () => {
    const from = snoozeAt
    snoozeAt = Date.now()
    if (snoozesEnded(await deskMarks(), from, snoozeAt)) bump('desk')
    if (snoozesEnded(await inboxSnoozes(), from, snoozeAt)) bump('inbox')
  },
})

// What teammates write and what only time changes (a missed tick, a wait that ran out) has no file of its own.
let lastInbox = ''
registerTimer({
  name: 'inbox-watch',
  label: 'Work',
  everyMs: INBOX_MS,
  safety: 'outward',
  run: async () => {
    if (!somebodyLooks()) return
    const { blocked, fresh, later } = await loadInbox()
    const now = JSON.stringify([blocked, fresh, later.snoozed, later.muted, later.waiting].map((rows) => rows.map(({ key, signature, title }) => [key, signature, title])))
    if (lastInbox !== '' && now !== lastInbox) bump('inbox')
    lastInbox = now
  },
})
