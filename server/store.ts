import { execFile } from 'node:child_process'
import { mkdir, rename, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { promisify } from 'node:util'
import { parsedJson, savedJson } from './keptJson.ts'
import { unreadable } from './unreadable.ts'
import { bump, wrote } from './topics.ts'

const run = promisify(execFile)

export const DATA_DIR = path.resolve(process.cwd(), process.env.PR_REVIEW_DATA_DIR ?? 'data')

export class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message)
  }
}

let cachedToken: string | null = null
let askingToken: Promise<string> | null = null

// Forty projects ask at the same moment after a start; one process answers all of them.
export const githubToken = async (): Promise<string> => cachedToken ?? (askingToken ??= askToken().finally(() => (askingToken = null)))

const askToken = async (): Promise<string> => {
  try {
    const { stdout } = await run('gh', ['auth', 'token'])
    cachedToken = stdout.trim()
  } catch {
    throw new HttpError(500, 'Could not read a GitHub token. Run `gh auth login` and retry.')
  }
  if (!cachedToken) throw new HttpError(500, 'gh returned an empty token. Run `gh auth login` and retry.')
  return cachedToken
}

export const forgetGithubToken = () => {
  cachedToken = null
}

const nameOf = (file: string) => path.relative(DATA_DIR, file)
const explain = (file: string) => `data/${nameOf(file)} could not be read. It is kept as it is`

// A file that is broken stays as it is until somebody repairs it: reading says so, and `writeJson` refuses to write over it.
// The value is shared by every reader until the file changes (`keptJson.ts`): copy it, never change it.
export const readJson = async (file: string): Promise<unknown> => {
  try {
    const value = await parsedJson(file)
    if (unreadable.mended(nameOf(file))) bump('inbox')
    return value
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      unreadable.mended(nameOf(file))
      return null
    }
    const reason = error instanceof Error ? error.message : String(error)
    if (unreadable.found(nameOf(file), reason)) {
      console.error(`[pr-review] ${explain(file)}: ${reason}`)
      bump('inbox')
    }
    throw new HttpError(500, explain(file))
  }
}

// Reads the broken ones again, so a repaired file is noticed without a restart.
export const unreadableFiles = async () => {
  await Promise.all(unreadable.list().map(({ file }) => readJson(path.join(DATA_DIR, file)).catch(() => undefined)))
  return unreadable.list()
}

export const writeJson = async (file: string, value: unknown, mode?: number) => {
  if (unreadable.has(nameOf(file))) await readJson(file)
  await mkdir(path.dirname(file), { recursive: true })
  const temp = `${file}.tmp`
  const text = JSON.stringify(value)
  await writeFile(temp, text, mode === undefined ? undefined : { mode })
  await rename(temp, file)
  savedJson(file)
  wrote(path.relative(DATA_DIR, file), text)
}
