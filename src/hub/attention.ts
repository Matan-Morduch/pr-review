import type { HubProject, PrStatus } from './hub'

export type Attention = 'you-now' | 'you' | 'machine' | 'settled' | 'idle'

const ATTENTION: Record<PrStatus, Attention> = {
  asks: 'you-now',
  changed: 'you-now',
  ready: 'you',
  review: 'you',
  claude: 'machine',
  ordering: 'machine',
  approved: 'settled',
  queued: 'machine',
  merged: 'settled',
  closed: 'idle',
  waiting: 'idle',
}

export const attentionOf = (status: PrStatus): Attention => ATTENTION[status]

export const waitsOnYou = (status: PrStatus) => attentionOf(status).startsWith('you')

export const projectNeedsYou = (project: Pick<HubProject, 'prs'>) => project.prs.some((pr) => waitsOnYou(pr.status))
