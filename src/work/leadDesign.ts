import type { StepName, WorkItem } from './work'
import { unreadDesign } from './work'
import { ownerName } from '../lib/owner'

export const READ_DESIGN = '[read-design]'

type DesignFacts = Pick<WorkItem, 'links' | 'design' | 'designReadAt' | 'messages'>

const lastFailure = (item: DesignFacts): string | null => {
  const last = item.messages.findLast((message) => message.role === 'claude' && message.step === 'design')
  if (!last?.failed || (item.designReadAt !== null && last.at <= item.designReadAt)) return null
  return last.text.split('\n').slice(0, 6).join(' ').slice(0, 600)
}

export const designRule = (item: DesignFacts, team: string | null, dir: string): string => {
  const canvases = item.links.filter((link) => link.kind === 'canvas').map((link) => link.url)
  if (canvases.length === 0) return ''
  const cannot = `Design canvas: ${canvases.join(', ')}. The account of your machine may not open it, and the herdr sessions you open cannot open claude.ai links, so never hand this to a session and never ask ${ownerName()} for screenshots of it.`
  if (!team) return `${cannot} No team machine is set up to read it: ask ${ownerName()} to add one in Settings → Connections.`
  const boards = item.design.length > 0 ? `The app read it with Claude and saved its boards as HTML on this machine in ${dir}: ${item.design.map((board) => (board.file ? `${board.name} (${board.file})` : board.name)).join(', ')}. Read those files for the design. The app copies them to the same folder on the machine of every session it opens, so a session's task may name these files.` : ''
  const unread = unreadDesign(item)
  if (unread.length === 0 && boards) return `${cannot} ${boards}`
  const failure = lastFailure(item)
  return [
    cannot,
    boards,
    `${unread.length > 0 ? 'Not read yet' : 'Read again if needed'}: the app reads design canvases with Claude on ${team} first, and by itself on each of ${ownerName()}'s other machines (their own computer too, when it is in Settings) when that account may not open the link, and saves each board as HTML on this machine in ${dir}.`,
    failure ? `The last read failed on every machine that answered: ${failure}` : '',
    `To have it read, write this line on its own: ${READ_DESIGN} and end your answer. The app reads the design after your answer ends and then starts you again. ${ownerName()} can also press Read the design on the work page.`,
  ]
    .filter(Boolean)
    .join(' ')
}

export const designAsked = (texts: readonly string[]): boolean => texts.some((text) => text.split('\n').some((line) => line.trim() === READ_DESIGN))

export const leadDesignRead = (dir: string): { step: StepName; then: Record<string, unknown> } => ({
  step: 'design',
  then: { step: 'ask', afterDesign: true, text: `The app read the design canvas, as you asked. The boards it found are saved on this machine in ${dir} (the design note below says which, or why reading failed). Go on with what you were doing.` },
})
