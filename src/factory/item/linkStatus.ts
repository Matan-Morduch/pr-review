import { unreadDesign, type WorkItem } from '../../work/work'
import type { Tone } from '../ui/kit'

export interface LinkFacts extends Pick<WorkItem, 'links' | 'designReadAt'> {
  teamMachineName: string | null
  teamRunning: boolean
  step: Pick<NonNullable<WorkItem['step']>, 'name' | 'status' | 'error'> | null
}

export interface LinkStatus {
  text: string
  full?: string
  tone?: Tone
  canRead: boolean
}

type Link = WorkItem['links'][number]

const designStatus = (work: LinkFacts, link: Link): LinkStatus => {
  const team = work.teamMachineName
  if (work.teamRunning && work.step?.name === 'design' && work.step.status === 'running') return { text: `Claude is reading it on ${team}`, tone: 'moving', canRead: false }
  if (!unreadDesign(work).includes(link.url)) return { text: 'Claude read it', tone: 'done', canRead: false }
  if (!team) return { text: 'Not read: no team machine can open claude.ai links', tone: 'you', canRead: false }
  const error = work.step?.name === 'design' && work.step.status === 'error' ? (work.step.error ?? 'it stopped') : null
  if (error) return { text: `Reading it failed: ${error.split('\n')[0]}`, full: error, tone: 'stopped', canRead: true }
  return { text: 'Not read yet', tone: 'you', canRead: true }
}

export const linkStatusOf = (work: LinkFacts, link: Link): LinkStatus =>
  link.kind === 'canvas' ? designStatus(work, link) : { text: link.sentAt ? 'Sent to Claude' : 'Not read yet', canRead: false }
