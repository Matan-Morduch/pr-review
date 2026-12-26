import { endOf } from '../factory/prOver'

const KEEP_MERGED_MS = 24 * 60 * 60 * 1000

// The queue looks at each entry once a minute; a PR that the hub already knows to be merged or closed does not wait for that.
export const withoutOver = <T extends { owner: string; repo: string; number: number; state: 'queued' | 'merged' | 'stopped'; note: string; needsYou: boolean }>(entries: readonly T[], prs: readonly { repo: string; number: number; state: string }[]): T[] => {
  const stateOf = new Map(prs.map((pr) => [`${pr.repo}#${pr.number}`.toLowerCase(), pr.state]))
  return entries.flatMap((entry) => {
    const end = entry.state === 'merged' ? null : endOf(stateOf.get(`${entry.owner}/${entry.repo}#${entry.number}`.toLowerCase()))
    return end === 'closed' ? [] : end === 'merged' ? [{ ...entry, state: 'merged' as const, note: 'merged', needsYou: false }] : [entry]
  })
}

type Aging = { state: 'queued' | 'merged' | 'stopped'; mergedAt?: string | null; checkedAt: string | null; queuedAt: string }

export const recentEntries = <T extends Aging>(entries: readonly T[], now: number): T[] =>
  entries.filter((entry) => entry.state !== 'merged' || now - Date.parse(entry.mergedAt ?? entry.checkedAt ?? entry.queuedAt) < KEEP_MERGED_MS)
