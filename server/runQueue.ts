import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import type { RunRequest } from './claude.ts'
import { DATA_DIR } from './store.ts'
import { bump } from './topics.ts'

export interface QueuedRun {
  ref: string
  request: RunRequest
  queuedAt: string
  waitingOnRunId: string | null
  waitingOnKind: string | null
  skipped?: string
}

export type QueuedView = Pick<QueuedRun, 'queuedAt' | 'waitingOnKind' | 'skipped'> & { kind: string }


const QUEUE_FILE = path.join(DATA_DIR, 'run-queue.json')

let queue: Record<string, QueuedRun> | null = null

const load = (): Record<string, QueuedRun> => {
  if (queue) return queue
  try {
    const stored: unknown = JSON.parse(readFileSync(QUEUE_FILE, 'utf8'))
    queue = typeof stored === 'object' && stored !== null ? (stored as Record<string, QueuedRun>) : {}
  } catch {
    queue = {}
  }
  return queue
}

const save = () => {
  mkdirSync(DATA_DIR, { recursive: true })
  writeFileSync(`${QUEUE_FILE}.tmp`, JSON.stringify(load()))
  renameSync(`${QUEUE_FILE}.tmp`, QUEUE_FILE)
  bump('runs')
}

export const queuedRun = (key: string): QueuedRun | null => load()[key] ?? null

export const queuedView = (key: string): QueuedView | null => {
  const entry = queuedRun(key)
  return entry ? { kind: entry.request.kind, queuedAt: entry.queuedAt, waitingOnKind: entry.waitingOnKind, ...(entry.skipped ? { skipped: entry.skipped } : {}) } : null
}

export const queuedKeys = (): string[] => Object.entries(load())
  .filter(([, entry]) => !entry.skipped)
  .map(([key]) => key)

export const putQueued = (key: string, entry: QueuedRun) => {
  load()[key] = entry
  save()
}

export const dropQueued = (key: string) => {
  delete load()[key]
  save()
}
