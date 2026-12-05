import type { HubProject } from '../hub/hub'
import type { QueueEntry } from './today'

export interface QueueGroup {
  title: string
  ticket: string | null
  entries: (QueueEntry & { label: string; tone: 'done' | 'warn' | 'bad' | 'busy' })[]
}

export const entryLabel = (entry: QueueEntry): { label: string; tone: 'done' | 'warn' | 'bad' | 'busy' } =>
  entry.state === 'merged' ? { label: 'Merged', tone: 'done' } : entry.state === 'stopped' ? { label: 'Stopped', tone: 'bad' } : entry.needsYou ? { label: 'Needs you', tone: 'warn' } : { label: 'On its way', tone: 'busy' }

export const groupQueue = (entries: readonly QueueEntry[], projects: readonly HubProject[]): QueueGroup[] => {
  const projectOf = (number: number) => projects.find((project) => project.prs.some((pr) => pr.number === number)) ?? null
  const groups = new Map<string, QueueGroup>()
  for (const entry of entries) {
    const project = projectOf(entry.number)
    const key = project?.ticket ?? 'other'
    const group = groups.get(key) ?? { title: project ? project.title || project.ticket : 'Outside a project', ticket: project?.ticket ?? null, entries: [] }
    group.entries.push({ ...entry, ...entryLabel(entry) })
    groups.set(key, group)
  }
  return [...groups.values()].map((group) => ({ ...group, entries: [...group.entries].sort((left, right) => left.number - right.number) }))
}

const KEEP_MERGED_MS = 24 * 60 * 60 * 1000

type Aging = { state: 'queued' | 'merged' | 'stopped'; mergedAt?: string | null; checkedAt: string | null; queuedAt: string }

export const recentEntries = <T extends Aging>(entries: readonly T[], now: number): T[] =>
  entries.filter((entry) => entry.state !== 'merged' || now - Date.parse(entry.mergedAt ?? entry.checkedAt ?? entry.queuedAt) < KEEP_MERGED_MS)
