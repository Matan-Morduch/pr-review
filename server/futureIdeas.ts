import { randomBytes } from 'node:crypto'
import path from 'node:path'
import { DATA_DIR, readJson, writeJson } from './store.ts'
import { changeIdeas, type FutureIdea, shapeIdeas } from '../src/work/futureIdeas.ts'

const FILE = path.join(DATA_DIR, 'future-ideas.json')

export const loadFutureIdeas = async (): Promise<{ ideas: FutureIdea[] }> => ({ ideas: shapeIdeas(await readJson(FILE), new Date().toISOString()) })

let writing: Promise<unknown> = Promise.resolve()

export const changeFutureIdeas = (body: Record<string, unknown>): Promise<{ ideas: FutureIdea[] }> => {
  const next = writing.then(async () => {
    const { ideas } = await loadFutureIdeas()
    const changed = changeIdeas(ideas, body, new Date().toISOString(), `i-${randomBytes(4).toString('hex')}`)
    await writeJson(FILE, { ideas: changed })
    return { ideas: changed }
  })
  writing = next.catch(() => undefined)
  return next
}
