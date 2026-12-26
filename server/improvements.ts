import path from 'node:path'
import { DATA_DIR, HttpError, readJson, writeJson } from './store.ts'
import { type Improvement, knownForPrompt, mergeFound, parseFound } from '../src/hub/improvements.ts'
import { type Job, readableAnswer } from '../src/hub/jobs.ts'

const FILE = path.join(DATA_DIR, 'improvements.json')
const MAX_RESEARCH = 40_000

interface Stored {
  projects: Record<string, Improvement[]>
}

const read = async (): Promise<Stored> => ({ projects: ((await readJson(FILE)) as Partial<Stored> | null)?.projects ?? {} })

let writing: Promise<unknown> = Promise.resolve()
const change = (ticket: string, apply: (items: Improvement[]) => Improvement[]): Promise<Improvement[]> => {
  const next = writing.then(async () => {
    const stored = await read()
    const items = apply(stored.projects[ticket] ?? [])
    await writeJson(FILE, { projects: { ...stored.projects, [ticket]: items } })
    return items
  })
  writing = next.catch(() => undefined)
  return next
}

export const allImprovements = async (): Promise<Record<string, Improvement[]>> => (await read()).projects
export const listImprovements = async (ticket: string) => ({ items: (await read()).projects[ticket] ?? [] })

export const knownImprovements = async (ticket: string): Promise<string> => knownForPrompt((await read()).projects[ticket] ?? [])

const text = (value: unknown): string => (typeof value === 'string' ? value : '')

export const afterImprovementJob = async (job: Job): Promise<void> => {
  if (job.state !== 'done' || job.stopped) return
  const now = new Date().toISOString()
  if (job.kind === 'improvements') await change(job.ticket, (items) => mergeFound(items, parseFound(job.result), now))
  if (job.kind === 'research' && job.answer) {
    const research = readableAnswer(job.answer).slice(0, MAX_RESEARCH)
    await change(job.ticket, (items) => items.map((item) => (item.id === job.subject ? { ...item, research, researchedAt: now } : item)))
  }
  if (job.kind === 'build' && /\/pull\/\d+/.test(text(job.result?.prUrl))) {
    const prUrl = text(job.result?.prUrl)
    await change(job.ticket, (items) => items.map((item) => (item.id === job.subject ? { ...item, prUrl } : item)))
  }
}

export const changeImprovement = async (ticket: string, body: Record<string, unknown>) => {
  const id = text(body.id)
  const known = (await read()).projects[ticket] ?? []
  if (!known.some((item) => item.id === id)) throw new HttpError(404, 'This request does not exist any more. Reload the page.')
  const items = await change(ticket, (before) =>
    before.map((item) =>
      item.id !== id
        ? item
        : {
            ...item,
            ignored: typeof body.ignored === 'boolean' ? body.ignored : item.ignored,
            waitingSince: body.wait === true ? new Date().toISOString() : body.wait === false ? null : (item.waitingSince ?? null),
            news: body.seen === true || body.ignored === true || body.wait === true ? null : item.news,
          },
    ),
  )
  return { items }
}
