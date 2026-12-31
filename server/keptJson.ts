import { readFileSync, statSync } from 'node:fs'
import { readFile, stat } from 'node:fs/promises'

// The data files are read by nearly every request and every timer, and parsing them again each time kept the one thread of the app busy.
// So the parsed value of a file is kept until the file changes. Every reader gets the same value: nobody may change it, only copy it.
const MAX_BYTES = 80_000_000

interface Kept {
  stamp: string
  bytes: number
  value: unknown
}

const kept = new Map<string, Kept>()
const reading = new Map<string, { stamp: string; value: Promise<unknown> }>()
// A save can give the new file the same size, time and number as one before it, so each save counts too.
const saves = new Map<string, number>()
let bytesKept = 0

const forget = (file: string) => {
  bytesKept -= kept.get(file)?.bytes ?? 0
  kept.delete(file)
}

export const savedJson = (file: string): void => {
  saves.set(file, (saves.get(file) ?? 0) + 1)
  forget(file)
}

const stampOf = (file: string, facts: { ino: bigint; size: bigint; mtimeNs: bigint }) => `${facts.ino}:${facts.size}:${facts.mtimeNs}:${saves.get(file) ?? 0}`

const freeze = (value: unknown): unknown => {
  if (value !== null && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value)
    Object.values(value).forEach(freeze)
  }
  return value
}
// Tests and the sandbox stop at once when something changes a kept value. The live app goes on without the cost of the check.
const IS_CHECKED = process.env.VITEST !== undefined || process.env.PR_REVIEW_SANDBOX !== undefined

const keep = (file: string, stamp: string, text: string): unknown => {
  const parsed: unknown = JSON.parse(text)
  const value = IS_CHECKED ? freeze(parsed) : parsed
  forget(file)
  if (text.length > MAX_BYTES) return value
  kept.set(file, { stamp, bytes: text.length, value })
  bytesKept += text.length
  for (const oldest of kept.keys()) {
    if (bytesKept <= MAX_BYTES) break
    forget(oldest)
  }
  return value
}

const known = (file: string, stamp: string): Kept | null => {
  const found = kept.get(file)
  if (found?.stamp !== stamp) return null
  // Last in the map is used last, so the first one is the one to drop.
  kept.delete(file)
  kept.set(file, found)
  return found
}

// Throws what reading or parsing throws; a broken or missing file is never answered from what it was before.
export const parsedJson = async (file: string): Promise<unknown> => {
  const stamp = stampOf(file, await stat(file, { bigint: true }))
  const found = known(file, stamp)
  if (found) return found.value
  const running = reading.get(file)
  if (running?.stamp === stamp) return running.value
  const value = readFile(file, 'utf8').then((text) => keep(file, stamp, text))
  reading.set(file, { stamp, value })
  try {
    return await value
  } finally {
    if (reading.get(file)?.value === value) reading.delete(file)
  }
}

export const parsedJsonNow = (file: string): unknown => {
  const stamp = stampOf(file, statSync(file, { bigint: true }))
  const found = known(file, stamp)
  return found ? found.value : keep(file, stamp, readFileSync(file, 'utf8'))
}
