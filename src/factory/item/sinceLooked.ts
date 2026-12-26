import { JOB_TITLE } from '../../hub/jobs'
import type { TimelineRow } from '../itemTimeline'

const DAY = 24 * 60 * 60 * 1000

const dayOf = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime()

const sinceWhen = (seen: Date, now: Date): string => {
  const days = Math.round((dayOf(now) - dayOf(seen)) / DAY)
  if (days <= 0) return `Since ${String(seen.getHours()).padStart(2, '0')}:${String(seen.getMinutes()).padStart(2, '0')}`
  if (days === 1) return 'Since yesterday'
  if (days < 7) return `Since ${seen.toLocaleDateString('en-US', { weekday: 'long' })}`
  return `Since ${seen.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}`
}

const mergedPr = (row: TimelineRow): string | null => (row.id.startsWith('merge:') ? (row.id.split('#').at(-1) ?? null) : (/^Merged #(\d+)/.exec(row.text)?.[1] ?? null))

const oneOrCount = (found: readonly string[], one: (name: string) => string, many: string) => (found.length === 0 ? [] : [found.length === 1 ? one(found[0]) : `${found.length} ${many}`])

// The news line under Next: the same rows as the history, only what happened after the last visit.
export const sinceLooked = (rows: readonly TimelineRow[], seenAt: string | null, now: Date): string => {
  if (!seenAt) return ''
  const seen = new Date(seenAt)
  const fresh = rows.filter((row) => Date.parse(row.at) > seen.getTime())
  const merged = [...new Set(fresh.map(mergedPr).filter((pr): pr is string => pr !== null))].map((pr) => `#${pr}`)
  const bugs = [...new Set(fresh.map((row) => /New bug ticket ([A-Z][A-Z0-9]*-\d+)/.exec(row.text)?.[1]).filter((id): id is string => Boolean(id)))]
  const opened = [...new Set(fresh.map((row) => /pull request #(\d+) opened/.exec(row.text)?.[1]).filter((pr): pr is string => Boolean(pr)))].map((pr) => `#${pr}`)
  const devtest = fresh.find((row) => row.id.startsWith('job:') && row.text === JOB_TITLE.devtest && row.tone === 'done' && row.detail)
  const stopped = fresh.filter((row) => row.tone === 'stopped').length
  const parts = [
    ...oneOrCount(merged, (pr) => `${pr} merged`, 'PRs merged'),
    ...oneOrCount(bugs, (id) => `bug ${id} found`, 'bugs found'),
    ...oneOrCount(opened, (pr) => `${pr} opened`, 'PRs opened'),
    ...(devtest ? [`test on demo: ${devtest.detail?.split(' · ')[0]}`] : []),
    ...(stopped > 0 ? [`${stopped} ${stopped === 1 ? 'thing' : 'things'} stopped`] : []),
  ]
  return parts.length === 0 ? '' : `${sinceWhen(seen, now)}: ${parts.join(' · ')}`
}
