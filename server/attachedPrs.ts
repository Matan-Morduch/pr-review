import path from 'node:path'
import { DATA_DIR, HttpError, readJson, writeJson } from './store.ts'

// Pull requests you put in a project by hand, because neither their title nor Linear links them to its ticket.
const FILE = path.join(DATA_DIR, 'attached-prs.json')
const PR = /^[\w.-]+\/[\w.-]+#\d+$/
const TICKET = /^[A-Z][A-Z0-9]*-\d+$/

type Attached = Record<string, string>
const read = async (): Promise<Attached> => ((await readJson(FILE)) as { prs?: Attached } | null)?.prs ?? {}

export const attachedTo = async (ticket: string): Promise<{ repo: string; number: number }[]> =>
  Object.entries(await read()).flatMap(([key, owner]) => {
    const [repo, number] = key.split('#')
    return owner === ticket ? [{ repo, number: Number(number) }] : []
  })

let writing: Promise<unknown> = Promise.resolve()
export const attachPr = (body: Record<string, unknown>): Promise<{ pr: string; ticket: string | null }> => {
  const pr = String(body.pr ?? '')
  const ticket = body.ticket === null ? null : String(body.ticket ?? '').toUpperCase()
  if (!PR.test(pr) || (ticket !== null && !TICKET.test(ticket))) throw new HttpError(400, 'Choose a pull request and a project')
  const next = writing.then(async () => {
    const { [pr]: _before, ...rest } = await read()
    await writeJson(FILE, { prs: ticket === null ? rest : { ...rest, [pr]: ticket } })
    return { pr, ticket }
  })
  writing = next.catch(() => undefined)
  return next
}
