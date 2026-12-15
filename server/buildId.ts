import { readFileSync } from 'node:fs'
import path from 'node:path'

export const BUILD_ID_FILE = 'build-id.txt'

let running: string | null = null

export const runningBuild = (): string | null => running

export const setRunningBuild = (id: string | null): void => {
  running = id
}

export const readBuildId = (dir: string): string | null => {
  try {
    return readFileSync(path.join(dir, BUILD_ID_FILE), 'utf8').trim() || null
  } catch {
    return null
  }
}
