import { randomBytes } from 'node:crypto'
import { emptyWork } from '../src/work/work.ts'
import { allMachines, shownLoads } from './machines.ts'
import { HttpError } from './store.ts'
import { readTranscript } from './vm.ts'
import { listWork, saveNewWork } from './work.ts'

const REPO = process.env.PR_REVIEW_DEFAULT_REPO ?? 'anchor-g/mono'
const SESSION = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const FOLDER = /^\/[^\0\n]{0,400}$/
const LAST_WORDS = 60

// A conversation that has no page goes on in the app: it becomes a task with the same session, machine and folder. Nothing runs until you write.
export const continueHere = async (body: Record<string, unknown>): Promise<{ id: string }> => {
  const { session, folder } = body
  const machine = (await allMachines()).find((entry) => entry.id === body.machine)
  if (!machine || typeof session !== 'string' || !SESSION.test(session) || typeof folder !== 'string' || !FOLDER.test(folder)) throw new HttpError(400, 'Which conversation?')
  const { items } = await listWork(true)
  const already = items.find((item) => item.sessionId === session && item.machine === machine.id && !item.archived)
  if (already) return { id: already.id }
  const live = (await shownLoads(REPO)).find((load) => load.id === machine.id)?.claude?.find((process) => process.sessionId === session)
  if (live?.state === 'running') throw new HttpError(409, 'Claude works on it right now. Go on with it once it is idle.')
  const talk = await readTranscript(folder, session, LAST_WORDS, machine.host)
  if (talk.missing) throw new HttpError(409, `This conversation is not on ${machine.name} any more`)
  const at = new Date().toISOString()
  const last = talk.entries.findLast((entry) => entry.role === 'assistant')
  const first = talk.entries.find((entry) => entry.role === 'user')?.text.split('\n')[0]
  const title = (typeof body.title === 'string' && body.title.trim()) || first || 'A conversation with Claude'
  const id = `w-${randomBytes(6).toString('hex')}`
  await saveNewWork({ ...emptyWork(id, 'task', machine.id, at), title: title.slice(0, 200), sessionId: session, started: true, worktree: folder, messages: last ? [{ role: 'claude', text: last.text, at: last.at || at }] : [] })
  return { id }
}
