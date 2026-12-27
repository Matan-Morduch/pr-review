import { answersText, type WorkItem } from './work'
import { ownerName } from '../lib/owner'

// For the first session of work that moved off a machine that stopped answering. Only what was pushed came along.
export const redoPrompt = (item: Pick<WorkItem, 'redo' | 'specDir' | 'questions' | 'answers' | 'planDecisions'>): string => {
  if (!item.redo) return ''
  const settled = [item, item.planDecisions].map(({ questions, answers }) => answersText(questions, answers.flatMap((answer) => (answer.sentAt === null ? [] : [{ ...answer, sentAt: null }])))).filter(Boolean)
  return [
    'This work moved here from a machine that stopped answering. Your worktree holds only what was pushed to GitHub, or a fresh master when nothing was. Earlier steps may have made files and commits that are not here.',
    `Before anything else, see what is missing${item.specDir ? `, starting with ${item.specDir}/` : ''}, and do that part again. Say in your answer what you did again.`,
    settled.length > 0 ? `${ownerName()} already answered these. Use the answers and do not ask again:\n${settled.join('\n')}` : '',
  ]
    .filter(Boolean)
    .join('\n')
}
