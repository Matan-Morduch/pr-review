import type { Job } from '../../hub/jobs'

type Finished = Pick<Job, 'kind' | 'state' | 'subject' | 'result' | 'stopped'>

export interface JobWrite {
  where?: 'linear' | 'github' | 'slack'
  url?: string
  wrote?: string
  fixed?: boolean
}

const text = (value: unknown) => (typeof value === 'string' ? value.trim() : '')
const https = (value: unknown) => (/^https:\/\//.test(text(value)) ? text(value) : undefined)

// Where a finished job wrote, read from its answer, so the Log can say it. A job that wrote nothing outside says nothing.
export const jobWrite = ({ kind, state, subject, result, stopped }: Finished): JobWrite => {
  if (state !== 'done' || stopped || !result) return {}
  switch (kind) {
    case 'fix':
    case 'build':
    case 'implement':
    case 'revert': {
      const url = https(result.prUrl)
      const number = /\/pull\/(\d+)/.exec(url ?? '')?.[1]
      return number ? { where: 'github', url, wrote: kind === 'revert' ? `Opened revert PR #${number}` : `Opened draft PR #${number} for ${subject}` } : {}
    }
    case 'ticket':
      return text(result.id) && result.existed !== true ? { where: 'linear', url: https(result.url), wrote: [`Created ${text(result.id)}`, !/^[A-Z][A-Z0-9]*-\d+$/.test(subject) && subject].filter(Boolean).join(' · ') } : {}
    case 'handover':
      return result.done === true ? { where: 'slack', wrote: `Handed ${subject} to a teammate` } : {}
    case 'comment':
      return result.done === true ? { where: 'linear', wrote: `Commented on ${subject}` } : {}
    case 'ask': {
      const sent = Array.isArray(result.sent) ? result.sent.length : 0
      return sent > 0 ? { where: 'slack', wrote: `Posted ${sent} question${sent === 1 ? '' : 's'} to Slack` } : {}
    }
    // Its ticket moves are events of their own, with Undo.
    case 'verify':
      return typeof result.fixed === 'boolean' ? { fixed: result.fixed } : {}
    default:
      return {}
  }
}
