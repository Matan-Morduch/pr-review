export interface DevtestCase {
  id: string
  title: string
  passed: boolean
  note: string
}

export interface DevtestBug {
  title: string
  area: 'backend' | 'frontend' | 'unclear'
  sure: boolean
  today: string
  expected: string
  evidence: string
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
}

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
  }))
  const bugs = list(result.bugs)
    .filter((entry) => text(entry.title) !== '')
    .map((entry) => ({
      title: text(entry.title),
      area: areaOf(entry.area),
      sure: entry.sure === true,
      today: text(entry.today) || text(entry.detail),
      expected: text(entry.expected),
      evidence: text(entry.evidence),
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
  }
}

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`

export const scoreLine = (report: DevtestReport): string => {
  const total = report.passed + report.failed
  return [`${report.passed} of ${total} passed`, plural(report.bugs.length, 'bug'), plural(report.questions.length, 'question')].join(' · ')
}

export const bugSubject = (title: string): string => title.slice(0, 80)

export const isTestRepo = (repo: string): boolean => /\/playwright-e2e$/i.test(repo)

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

export const bugOutcome = (title: string, dismissed: string[], jobs: TicketJob[]): BugOutcome => {
  if (dismissed.includes(title)) return { state: 'dismissed' }
  const job = jobs.findLast((candidate) => candidate.kind === 'ticket' && candidate.subject === bugSubject(title))
  if (!job) return { state: 'none' }
  if (job.state === 'queued' || job.state === 'running') return { state: 'creating' }
  const id = text(job.result?.id)
  if (job.state === 'failed' || !id) return { state: 'failed' }
  return { state: 'created', id, url: text(job.result?.url), then: job.input.then ?? '' }
}

export const ticketRequest = (bug: DevtestBug, then?: 'none' | 'fix'): { kind: 'ticket'; subject: string; input: Record<string, string> } => ({
  kind: 'ticket' as const,
  subject: bugSubject(bug.title),
  input: {
    title: bug.title,
    detail: [bug.today && `What happens today:\n${bug.today}`, bug.expected && `What should happen:\n${bug.expected}`, bug.evidence && `Evidence:\n${bug.evidence}`].filter(Boolean).join('\n\n'),
    area: bug.area,
    ...(then ? { then } : {}),
  },
})
