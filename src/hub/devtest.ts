export interface Media {
  file: string
  caption: string
}

export interface DevtestCase {
  id: string
  title: string
  passed: boolean
  note: string
  media: Media[]
}

export interface DevtestStep {
  text: string
  media: string
}

export interface DevtestBug {
  title: string
  summary: string
  area: 'backend' | 'frontend' | 'unclear'
  sure: boolean
  steps: DevtestStep[]
  today: string
  expected: string
  actual: string
  why: string
  dev: string
  media: Media[]
}

export interface DevtestReport {
  passed: number
  failed: number
  cases: DevtestCase[]
  bugs: DevtestBug[]
  questions: string[]
  setup: string
  branch: string
  runUrl: string
  video: string
}

const MEDIA_FILE = /^[\w][\w .()-]*(\/[\w][\w .()-]*)?\.(png|jpe?g|webp|gif|webm|mp4)$/i

export const safeMediaFile = (file: string): string => (MEDIA_FILE.test(file) && !file.includes('..') ? file : '')

export const isVideo = (file: string): boolean => /\.(webm|mp4)$/i.test(file)

export const parseMedia = (value: unknown): Media[] =>
  (Array.isArray(value) ? value : []).flatMap((entry): Media[] => {
    const file = safeMediaFile(typeof entry === 'string' ? entry : text((entry as Record<string, unknown> | null)?.file))
    return file ? [{ file, caption: typeof entry === 'string' ? '' : text((entry as Record<string, unknown>).caption) }] : []
  })

const text = (value: unknown): string => (typeof value === 'string' ? value.trim() : '')
const list = (value: unknown): Record<string, unknown>[] => (Array.isArray(value) ? value.filter((entry): entry is Record<string, unknown> => typeof entry === 'object' && entry !== null) : [])

const areaOf = (value: unknown): DevtestBug['area'] => (value === 'backend' || value === 'frontend' ? value : 'unclear')

export const parseDevtest = (result: Record<string, unknown> | null): DevtestReport | null => {
  if (!result) return null
  const cases = list(result.cases).map((entry, position) => ({
    id: text(entry.id) || `TC-${String(position + 1).padStart(3, '0')}`,
    title: text(entry.title),
    passed: entry.passed === true,
    note: text(entry.note),
    media: parseMedia(entry.media),
  }))
  const bugs = list(result.bugs)
    .filter((entry) => text(entry.title) !== '')
    .map((entry) => ({
      title: text(entry.title),
      summary: text(entry.summary),
      area: areaOf(entry.area),
      sure: entry.sure === true,
      steps: list(entry.steps).flatMap((step) => (text(step.text) ? [{ text: text(step.text), media: safeMediaFile(text(step.media)) }] : [])),
      today: text(entry.today) || text(entry.detail),
      expected: text(entry.expected),
      actual: text(entry.actual),
      why: text(entry.why),
      dev: text(entry.dev) || text(entry.evidence),
      media: parseMedia(entry.media),
    }))
  const counted = (value: unknown, fallback: number) => (typeof value === 'number' && Number.isFinite(value) ? value : fallback)
  return {
    passed: counted(result.passed, cases.filter((entry) => entry.passed).length),
    failed: counted(result.failed, cases.filter((entry) => !entry.passed).length),
    cases,
    bugs,
    questions: Array.isArray(result.questions) ? result.questions.filter((question): question is string => typeof question === 'string' && question.trim() !== '').map((question) => question.trim()) : [],
    setup: text(result.setup),
    branch: text(result.branch),
    runUrl: text(result.runUrl),
    video: safeMediaFile(text(result.video)),
  }
}

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`

export const scoreLine = (report: DevtestReport): string => {
  const total = report.passed + report.failed
  return [`${report.passed} of ${total} passed`, plural(report.bugs.length, 'bug'), plural(report.questions.length, 'question')].join(' · ')
}

// Trimmed as the server stores a job's subject, or a cut that ends in a space never finds its ticket job.
export const bugSubject = (title: string): string => title.slice(0, 80).trim()

export const isTestRepo = (repo: string): boolean => /\/playwright-e2e$/i.test(repo)

// Of the test repository only a feature E2E suite (qa/…) belongs to a project; dev test branches never do.
export const shownTestPr = (repo: string, headRef: string): boolean => !isTestRepo(repo) || headRef.startsWith('qa/')

export interface DevtestJob {
  id: string
  ticket: string
  kind: string
  subject: string
  state: 'queued' | 'running' | 'done' | 'failed'
  stopped?: boolean
  seen: boolean
  finishedAt: string | null
  result: Record<string, unknown> | null
}

export interface DevtestBadge {
  state: 'running' | 'passed' | 'bugs' | 'failed'
  text: string
}

export const devtestBadges = (jobs: DevtestJob[]): Record<string, DevtestBadge> => {
  const latest = new Map<string, DevtestJob>()
  for (const job of jobs) if (job.kind === 'devtest' && job.subject === job.ticket) latest.set(job.ticket, job)
  const badges: Record<string, DevtestBadge> = {}
  for (const [ticket, job] of latest) {
    if (job.state === 'queued' || job.state === 'running') {
      badges[ticket] = { state: 'running', text: job.state === 'queued' ? 'Dev test waiting' : 'Dev testing' }
      continue
    }
    if (job.seen || job.stopped) continue
    const report = parseDevtest(job.result)
    if (job.state === 'failed' || !report) {
      badges[ticket] = { state: 'failed', text: 'Dev test failed' }
      continue
    }
    badges[ticket] = { state: report.bugs.length > 0 ? 'bugs' : 'passed', text: `Dev test ${report.passed}/${report.passed + report.failed}${report.bugs.length > 0 ? ` · ${plural(report.bugs.length, 'bug')}` : ''}` }
  }
  return badges
}

export type BugOutcome =
  | { state: 'none' }
  | { state: 'dismissed' }
  | { state: 'creating' }
  | { state: 'failed' }
  | { state: 'created'; id: string; url: string; then: string }

interface TicketJob {
  kind: string
  subject: string
  state: 'queued' | 'running' | 'done' | 'failed'
  input: Record<string, string>
  result: Record<string, unknown> | null
}

export const isShortFormat = (report: DevtestReport): boolean => report.bugs.every((bug) => bug.summary !== '')

export const bugMedia = (bug: DevtestBug): Media[] => {
  const fromSteps = bug.steps.filter((step) => step.media !== '').map((step) => ({ file: step.media, caption: step.text }))
  const byFile = new Map<string, Media>()
  for (const entry of [...bug.media, ...fromSteps]) if (!byFile.has(entry.file)) byFile.set(entry.file, entry)
  return [...byFile.values()]
}

export const mediaDirOf = (jobId: string): string => `~/pr-review-media/${jobId}`

export const mediaUrl = (jobId: string, file: string): string => `/api/media?job=${encodeURIComponent(jobId)}&file=${encodeURIComponent(file)}`

export const bugOutcome = (title: string, dismissed: string[], jobs: TicketJob[]): BugOutcome => {
  if (dismissed.includes(title)) return { state: 'dismissed' }
  const job = jobs.findLast((candidate) => candidate.kind === 'ticket' && candidate.subject === bugSubject(title))
  if (!job) return { state: 'none' }
  if (job.state === 'queued' || job.state === 'running') return { state: 'creating' }
  const id = text(job.result?.id)
  if (job.state === 'failed' || !id) return { state: 'failed' }
  return { state: 'created', id, url: text(job.result?.url), then: job.input.then ?? '' }
}

const stepsText = (bug: DevtestBug): string => (bug.steps.length > 0 ? bug.steps.map((step, position) => `${position + 1}. ${step.text}`).join('\n') : bug.today)

export const bugTicketText = (bug: DevtestBug): string =>
  [
    bug.summary,
    stepsText(bug) && `**Steps to reproduce:**\n\n${stepsText(bug)}`,
    `**Actual result:**\n${bug.actual || '(see the steps)'}`,
    bug.expected && `**Expected result:**\n${bug.expected}`,
    bug.why && `**Why it happens:**\n${bug.why}`,
    bug.dev && `+++ For developers\n\n${bug.dev}\n\n+++`,
  ]
    .filter(Boolean)
    .join('\n\n')

export const ticketRequest = (bug: DevtestBug, then?: 'none' | 'fix', fromJob?: string, note = ''): { kind: 'ticket'; subject: string; input: Record<string, string> } => {
  const media = fromJob ? bugMedia(bug).map((entry) => `${mediaDirOf(fromJob)}/${entry.file}${entry.caption ? ` (${entry.caption})` : ''}`) : []
  return {
    kind: 'ticket' as const,
    subject: bugSubject(bug.title),
    input: {
      title: bug.title,
      detail: bugTicketText(bug),
      area: bug.area,
      ...(then ? { then } : {}),
      ...(media.length > 0 ? { media: media.join('\n') } : {}),
      ...(note ? { note } : {}),
    },
  }
}

export const jobMedia = (result: Record<string, unknown> | null): Media[] => {
  if (!result) return []
  const video = safeMediaFile(text(result.video))
  const cases = list(result.cases).flatMap((entry) => parseMedia(entry.media))
  const byFile = new Map<string, Media>()
  for (const entry of [...parseMedia(result.media), ...cases, ...(video ? [{ file: video, caption: 'The full run' }] : [])]) if (!byFile.has(entry.file)) byFile.set(entry.file, entry)
  return [...byFile.values()]
}

export const bugContext = (bug: DevtestBug, jobId: string): string =>
  [
    `Found by the dev test (app job ${jobId}); its pictures and videos are in ${mediaDirOf(jobId)} on this machine.`,
    `Title: ${bug.title}`,
    bug.summary && `In short: ${bug.summary}`,
    `Area: ${bug.area}${bug.sure ? '' : ' (the dev test was not sure it is a bug)'}`,
    stepsText(bug) && `Steps:\n${stepsText(bug)}`,
    bug.actual && `What the user sees: ${bug.actual}`,
    bug.expected && `What should happen: ${bug.expected}`,
    bug.why && `Why it happens: ${bug.why}`,
    bug.dev && `For developers: ${bug.dev}`,
  ]
    .filter(Boolean)
    .join('\n')
