import { events } from './events.ts'
import { currentRun } from './claude.ts'
import { requireItem } from './itemActions.ts'
import { HttpError } from './store.ts'
import { change, createWork, loadWork, removeAlert, runKey } from './work.ts'
import { asIdea } from '../src/factory/asIdea.ts'

export const turnIntoIdea = async (body: Record<string, unknown>): Promise<{ id: string }> => {
  const item = await requireItem(body.id)
  if (item.kind === 'idea') return { id: item.id }
  if (item.kind === 'feature') throw new HttpError(409, 'A feature has its ticket and PRs. Start a new idea instead')
  const note = (id: string) => events.note({ type: 'item.kind', by: 'you', item: `work:${id}`, text: `Became an idea · it was a ${item.kind}` })
  if (!item.workId) {
    const made = await createWork({ kind: 'idea', title: item.title, notes: [`From ${item.kind === 'bug' ? 'the bug' : 'the request'} ${item.ticket ?? ''} “${item.title}”.`, typeof body.about === 'string' ? body.about.slice(0, 8000) : ''].filter(Boolean).join('\n\n') })
    note(made.id)
    return { id: `work:${made.id}` }
  }
  if (currentRun(runKey(item.workId, false))?.status === 'running') throw new HttpError(409, 'Claude is working on it. Stop it or wait')
  const before = await loadWork(item.workId)
  if (before.fix?.pr || before.task?.report?.prUrl) throw new HttpError(409, 'It has a pull request already. Close that first')
  await change(item.workId, (work) => asIdea(work, new Date().toISOString()))
  for (const link of before.links) if (link.kind === 'slack') await removeAlert({ link: link.url })
  note(item.workId)
  return { id: `work:${item.workId}` }
}
