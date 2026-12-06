const TEAM_ID = 'T02H7PE4FH7'
const PERMALINK = /^https:\/\/[a-z0-9-]+\.slack\.com\/archives\/([A-Z0-9]+)\/p(\d{10})(\d{6})(?:\?(.*))?$/

export const slackHref = (url: string): string => {
  const found = PERMALINK.exec(url)
  if (!found) return url
  const [, channel, seconds, micros, query] = found
  const thread = new URLSearchParams(query ?? '').get('thread_ts')
  return `slack://channel?team=${TEAM_ID}&id=${channel}&message=${seconds}.${micros}${thread ? `&thread_ts=${thread}` : ''}`
}
