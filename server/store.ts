import { execFile } from 'node:child_process'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { promisify } from 'node:util'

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

export const githubToken = async (): Promise<string> => {
  if (cachedToken) return cachedToken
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

export const readJson = async (file: string): Promise<unknown> => {
  try {
    return JSON.parse(await readFile(file, 'utf8'))
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw error
  }
}

export const writeJson = async (file: string, value: unknown, mode?: number) => {
  await mkdir(path.dirname(file), { recursive: true })
  const temp = `${file}.tmp`
  await writeFile(temp, JSON.stringify(value), mode === undefined ? undefined : { mode })
  await rename(temp, file)
}
