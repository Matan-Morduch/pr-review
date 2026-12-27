import { safeMediaFile } from './devtest'
import type { JobRequest } from './jobs'
import { isWorking, type Line, mergeEnabled, type PreviewJob, type PreviewTest, previewSubject } from './previewTest'

// Two short videos with a voice after a preview test: what is new with the flag on, and the same screens with it off.

export interface PreviewVideo {
  kind: 'new' | 'off'
  file: string
  title: string
  seconds: number
  // What looked wrong while it was recorded, in one line. Empty when all was well.
  problem: string
}

export type VideosShown =
  | { state: 'offer' }
  | { state: 'making'; job: string }
  | { state: 'failed'; job: string; note: string }
  | { state: 'done'; job: string; videos: PreviewVideo[]; note: string; stale: boolean }

export const VIDEO_LABEL: Record<PreviewVideo['kind'], string> = { new: 'What is new', off: 'With the flag off' }

const AUTO_WITHIN_MS = 60 * 60_000

const text = (value: unknown): string => (typeof value === 'string' ? value.trim() : '')

// Only videos that really came back from the machine are shown.
export const videosOf = (result: Record<string, unknown> | null, files: readonly string[]): PreviewVideo[] =>
  (Array.isArray(result?.videos) ? result.videos : []).flatMap((entry: Record<string, unknown> | null): PreviewVideo[] => {
    const file = safeMediaFile(text(entry?.file))
    const kind = entry?.kind === 'off' ? 'off' : entry?.kind === 'new' ? 'new' : null
    if (!file || !kind || !files.includes(file)) return []
    return [{ kind, file, title: text(entry?.title).slice(0, 160), seconds: typeof entry?.seconds === 'number' && entry.seconds > 0 ? Math.round(entry.seconds) : 0, problem: text(entry?.problem).slice(0, 300) }]
  })

export const lengthWords = (seconds: number): string => (seconds > 0 ? `${Math.floor(seconds / 60)}:${String(Math.round(seconds) % 60).padStart(2, '0')}` : '')

export const videosShown = (test: PreviewTest, job: PreviewJob | null, files: readonly string[], working: boolean): VideosShown | null => {
  const canOffer = test.phase === 'testing' && !working && test.runs.length > 0
  if (!job) return canOffer ? { state: 'offer' } : null
  if (job.state === 'queued' || job.state === 'running') return { state: 'making', job: job.id }
  if (job.stopped) return canOffer ? { state: 'offer' } : null
  const videos = videosOf(job.result, files)
  const note = text(job.result?.note).slice(0, 300)
  if (job.state === 'failed' || videos.length === 0) return { state: 'failed', job: job.id, note: note || (job.answer ?? '').split('\n')[0].slice(0, 200) || 'Claude made no video' }
  return { state: 'done', job: job.id, videos, note, stale: job.input.sha !== test.testedSha }
}

export const videoRequest = (test: PreviewTest, lines: readonly Line[]): JobRequest => ({
  kind: 'preview-video',
  subject: previewSubject(test.pr),
  input: {
    pr: test.pr,
    number: String(test.number),
    title: test.title,
    branch: test.branch,
    sha: test.testedSha,
    url: test.url,
    prTicket: test.prTicket,
    cases: lines.map((line) => `${line.id}: ${line.title} (${line.state === 'green' ? 'passed' : line.state === 'red' ? 'bug' : line.state})`).join('\n'),
  },
})

// By itself once per commit, right after a test in which every line passed. An older test gets its videos from your click.
export const videosStartNow = (test: PreviewTest, jobs: readonly PreviewJob[], lines: readonly Line[], now: number): boolean => {
  if (test.phase !== 'testing' || test.videos?.sha === test.testedSha || !mergeEnabled(lines, isWorking(test, jobs))) return false
  const last = jobs.find((job) => job.id === test.runs.at(-1))
  return last?.state === 'done' && last.finishedAt !== null && now - Date.parse(last.finishedAt) < AUTO_WITHIN_MS
}
