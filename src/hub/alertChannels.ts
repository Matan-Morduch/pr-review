import { checkedChannels, cleanChannel, cleanChannels, hasChannel, sameChannel } from '../lib/channelNames'

// Chosen in Settings for the whole app. Both empty means the hourly reading is off.
export interface AlertChannels {
  alerts: string[]
  escalations: string[]
}

export interface StoredAlertChannels extends AlertChannels {
  // Slack's id of a channel, as its links have it. Learned from the alerts, because a link has no name in it.
  ids: Record<string, string>
  // Taken off the list: their alerts are hidden, also the ones a running reading still brings.
  left: string[]
}

export interface AlertFrom {
  channel: string | null
  escalation: boolean
}

export const NO_CHANNELS: StoredAlertChannels = { alerts: [], escalations: [], ids: {}, left: [] }

// The two channels that were written into the code before they could be chosen.
const BEFORE_THE_CHOICE: StoredAlertChannels = { alerts: ['#production'], escalations: ['#rnd-escalations'], ids: { C02GWV1PHM0: '#production', C0601301CJV: '#rnd-escalations' }, left: [] }

const channelIdOf = (link: string): string | null => /\/archives\/([A-Z0-9]+)/.exec(link)?.[1] ?? null

export const isWatching = ({ alerts, escalations }: AlertChannels): boolean => alerts.length + escalations.length > 0

export const withIds = <T extends StoredAlertChannels>(store: T, alerts: readonly { channel: string; link: string }[]): T => {
  const chosen = [...store.alerts, ...store.escalations]
  const learned = alerts.flatMap(({ channel, link }): [string, string][] => {
    const id = channelIdOf(link)
    const name = chosen.find((one) => sameChannel(one, channel))
    return id && name ? [[id, name]] : []
  })
  return learned.every(([id, name]) => store.ids[id] === name) ? store : { ...store, ids: { ...store.ids, ...Object.fromEntries(learned) } }
}

// Without saved channels: a copy that has read the alerts before keeps the two it always read. A new copy never read any, because it cannot before somebody chooses a channel.
export const firstChannels = (alertData: unknown): StoredAlertChannels => {
  const data = (typeof alertData === 'object' && alertData !== null ? alertData : {}) as { alerts?: unknown; loadedAt?: unknown; triedAt?: unknown }
  const alerts = Array.isArray(data.alerts) ? (data.alerts as { channel?: unknown; link?: unknown }[]).filter((one): one is { channel: string; link: string } => typeof one?.channel === 'string' && typeof one.link === 'string') : []
  const hasRead = Boolean(data.loadedAt) || Boolean(data.triedAt) || alerts.length > 0
  return hasRead ? withIds(BEFORE_THE_CHOICE, alerts) : NO_CHANNELS
}

export const savedChannels = (stored: unknown): StoredAlertChannels => {
  const given = stored as Partial<StoredAlertChannels>
  const ids = Object.entries(given.ids ?? {}).flatMap(([id, name]): [string, string][] => {
    const channel = cleanChannel(name)
    return channel ? [[id, channel]] : []
  })
  return { alerts: cleanChannels(given.alerts), escalations: cleanChannels(given.escalations), ids: Object.fromEntries(ids), left: cleanChannels(given.left) }
}

export const changedChannels = (before: StoredAlertChannels, body: Record<string, unknown>): StoredAlertChannels | { problem: string } => {
  const alerts = checkedChannels(body.alerts ?? before.alerts)
  if ('problem' in alerts) return alerts
  const escalations = checkedChannels(body.escalations ?? before.escalations)
  if ('problem' in escalations) return escalations
  const twice = alerts.channels.find((channel) => hasChannel(escalations.channels, channel))
  if (twice) return { problem: `${twice} can be in one of the two lists only: alerts or escalations.` }
  const now = [...alerts.channels, ...escalations.channels]
  const left = [...before.left, ...before.alerts, ...before.escalations].filter((channel) => !hasChannel(now, channel))
  return { ...before, alerts: alerts.channels, escalations: escalations.channels, left: left.filter((channel, position) => left.findIndex((other) => sameChannel(other, channel)) === position).slice(-50) }
}

export const alertsShown = <T extends { channel: string }>(alerts: readonly T[], store: StoredAlertChannels): (T & { escalation: boolean })[] =>
  isWatching(store) ? alerts.filter((alert) => !hasChannel(store.left, alert.channel)).map((alert) => ({ ...alert, escalation: hasChannel(store.escalations, alert.channel) })) : []

export const alertFrom = (links: readonly { url: string }[], store: StoredAlertChannels): AlertFrom => {
  const channel = links.map((link) => store.ids[channelIdOf(link.url) ?? '']).find((name) => name !== undefined) ?? null
  return { channel, escalation: channel !== null && hasChannel(store.escalations, channel) }
}
