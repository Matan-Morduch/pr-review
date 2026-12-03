import { parseJobResult } from './jobs'

export interface SlackChannelsView {
  channels: string[]
  loadedAt: string | null
  error: string | null
  loading: boolean
}

export const channelsPrompt = [
  'List the names of all Slack channels you can see: every public channel, and the private ones you are a member of. Leave out archived channels and direct messages. Follow the pagination to the end.',
  'Read only: write nothing in Slack and change nothing.',
  'Finish with one line of JSON and nothing after it:',
  '{"channels": ["channel-name", "other-channel"]}',
].join('\n')

const NAME = /^[\p{L}\p{N}._-]{1,80}$/u

export const parseChannels = (answer: string): string[] | null => {
  const listed = parseJobResult(answer)?.channels
  if (!Array.isArray(listed)) return null
  const names = listed
    .filter((entry): entry is string => typeof entry === 'string')
    .map((entry) => entry.trim().replace(/^#/, ''))
    .filter((entry) => NAME.test(entry))
  return names.length > 0 ? [...new Set(names)].sort((left, right) => left.localeCompare(right)).map((name) => `#${name}`) : null
}
