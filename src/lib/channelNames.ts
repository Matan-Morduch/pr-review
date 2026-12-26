// Slack channel names go into the prompts of Claude runs, so a name is one word of letters, digits, dots, dashes and underscores, never free text.
const NAME = /^[\p{L}\p{N}._-]{1,80}$/u
export const MAX_CHANNELS = 20

export const cleanChannel = (value: unknown): string | null => {
  const name = typeof value === 'string' ? value.trim().replace(/^#/, '') : ''
  return NAME.test(name) ? `#${name}` : null
}

export const sameChannel = (left: string, right: string): boolean => left.replace(/^#/, '').toLowerCase() === right.replace(/^#/, '').toLowerCase()

export const hasChannel = (channels: readonly string[], channel: string): boolean => channels.some((one) => sameChannel(one, channel))

export const cleanChannels = (values: unknown): string[] =>
  (Array.isArray(values) ? values : [])
    .map(cleanChannel)
    .filter((name): name is string => name !== null)
    .filter((name, position, all) => all.findIndex((other) => sameChannel(other, name)) === position)
    .slice(0, MAX_CHANNELS)

export const channelProblem = (value: unknown): string => `"${String(value).slice(0, 60)}" is not a Slack channel name. Use one like #my-channel.`

// What somebody typed or sent: every name must be right, so nothing is dropped without a word.
export const checkedChannels = (values: unknown): { channels: string[] } | { problem: string } => {
  if (!Array.isArray(values)) return { problem: 'Send the channels as a list' }
  const wrong = values.find((value) => cleanChannel(value) === null)
  if (wrong !== undefined) return { problem: channelProblem(wrong) }
  return values.length > MAX_CHANNELS ? { problem: `Choose at most ${MAX_CHANNELS} channels` } : { channels: cleanChannels(values) }
}

// The one free text field a project had before: usually one name, maybe a few with commas. Other text names no channel.
export const channelsInText = (text: unknown): string[] => {
  const parts = typeof text === 'string' ? text.split(/[,;]|\s+(?=#)/).map((part) => part.trim()).filter(Boolean) : []
  return parts.every((part) => cleanChannel(part) !== null) ? cleanChannels(parts) : []
}
