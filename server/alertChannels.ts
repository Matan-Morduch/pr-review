import path from 'node:path'
import { type AlertChannels, changedChannels, firstChannels, savedChannels, type StoredAlertChannels, withIds } from '../src/hub/alertChannels.ts'
import { DATA_DIR, HttpError, readJson, writeJson } from './store.ts'

const FILE = path.join(DATA_DIR, 'alert-channels.json')
const ALERTS_FILE = path.join(DATA_DIR, 'work-alerts.json')

let writing: Promise<unknown> = Promise.resolve()
const inTurn = <T>(work: () => Promise<T>): Promise<T> => {
  const next = writing.then(work)
  writing = next.catch(() => undefined)
  return next
}

// Decided once and written down, so what happens to the alert data later never changes the answer.
const load = async (): Promise<StoredAlertChannels> => {
  const stored = await readJson(FILE)
  if (stored) return savedChannels(stored)
  const first = firstChannels(await readJson(ALERTS_FILE))
  await writeJson(FILE, first)
  return first
}

const change = (apply: (store: StoredAlertChannels) => StoredAlertChannels): Promise<StoredAlertChannels> =>
  inTurn(async () => {
    const before = await load()
    const after = apply(before)
    if (after !== before) await writeJson(FILE, after)
    return after
  })

export const alertChannels = (): Promise<StoredAlertChannels> => inTurn(load)

export const channelsOnly = ({ alerts, escalations }: AlertChannels): AlertChannels => ({ alerts, escalations })

export const alertChannelsView = async (): Promise<AlertChannels> => channelsOnly(await alertChannels())

export const saveAlertChannels = async (body: Record<string, unknown>): Promise<AlertChannels> =>
  channelsOnly(
    await change((before) => {
      const after = changedChannels(before, body)
      if ('problem' in after) throw new HttpError(400, after.problem)
      return after
    }),
  )

export const learnChannelIds = (alerts: readonly { channel: string; link: string }[]) => change((store) => withIds(store, alerts))
