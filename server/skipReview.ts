import path from 'node:path'
import { DATA_DIR, HttpError, readJson, writeJson } from './store.ts'

const FILE = path.join(DATA_DIR, 'skip-review.json')

export interface SkipReview {
  imports: boolean
  builders: boolean
  buildersAppliedTo: string[]
}

export const readSkipReview = async (): Promise<SkipReview> => {
  const stored = (await readJson(FILE)) as Partial<SkipReview> | null
  return {
    imports: stored?.imports !== false,
    builders: stored?.builders === true,
    buildersAppliedTo: Array.isArray(stored?.buildersAppliedTo) ? stored.buildersAppliedTo.filter((key) => typeof key === 'string') : [],
  }
}

export const publicSkipReview = async () => {
  const { imports, builders } = await readSkipReview()
  return { imports, builders }
}

export const saveSkipReview = async (body: Record<string, unknown>) => {
  if (typeof body.imports !== 'boolean' || typeof body.builders !== 'boolean') throw new HttpError(400, 'imports and builders must be true or false')
  const stored = await readSkipReview()
  await writeJson(FILE, { ...stored, imports: body.imports, builders: body.builders })
  return { imports: body.imports, builders: body.builders }
}

export const markBuildersApplied = async (key: string) => {
  const stored = await readSkipReview()
  if (!stored.buildersAppliedTo.includes(key)) await writeJson(FILE, { ...stored, buildersAppliedTo: [...stored.buildersAppliedTo, key] })
  return { ok: true }
}
