import { prNumberOf } from '../src/hub/automation.ts'
import { type Job, refixRequest } from '../src/hub/jobs.ts'
import { type DevTestCase, fixAttempts, fixProgress, type FixFacts, type FixProgress, prNumberOfUrl, retryOf } from '../src/work/fixProgress.ts'
import { fixTicketOf } from '../src/work/work.ts'
import { automationState, pollProject, watchNewProject } from './automation.ts'
import { loadHub } from './hub.ts'
import { allJobs, requestJob } from './jobs.ts'
import { HttpError } from './store.ts'
import { loadWork } from './work.ts'

const casesOf = (value: unknown): DevTestCase[] =>
  (Array.isArray(value) ? value : []).flatMap((entry: unknown) => {
    const item = entry as { title?: unknown; passed?: unknown; note?: unknown } | null
    return item && typeof item.title === 'string' && typeof item.passed === 'boolean' ? [{ title: item.title, passed: item.passed, note: typeof item.note === 'string' ? item.note : '' }] : []
  })

const fixOf = async (id: string): Promise<{ ticket: string; number: number | null }> => {
  const item = await loadWork(id)
  const ticket = fixTicketOf(item)
  if (!ticket || !item.fix) throw new HttpError(409, 'This investigation has no fix yet')
  return { ticket, number: prNumberOf(item.fix.pr) }
}

const DEV_TEST_STATES = new Set(['queued', 'running', 'done', 'failed'])

const testsOf = (number: number, jobs: Job[]) => jobs.filter((job) => job.kind === 'verify' && job.input.pr === String(number) && DEV_TEST_STATES.has(job.state))

const devTestOf = (job: Job): FixFacts['devTests'][number] => ({
  state: job.state as FixFacts['devTests'][number]['state'],
  fixed: typeof job.result?.fixed === 'boolean' ? job.result.fixed : null,
  detail: typeof job.result?.detail === 'string' ? job.result.detail : '',
  cases: casesOf(job.result?.cases),
})

const attemptsOf = async (id: string) => {
  const { ticket, number } = await fixOf(id)
  const jobs = (await allJobs()).filter((job) => job.ticket === ticket)
  const attempts = number === null ? [] : fixAttempts(number, jobs)
  return { ticket, jobs, current: attempts.at(-1) ?? null, earlier: attempts.at(-2) ?? null }
}

export const loadFixProgress = async (id: string): Promise<FixProgress & { ticket: string; prSummary: string }> => {
  const { ticket, jobs, current, earlier } = await attemptsOf(id)
  const [hub, automation] = await Promise.all([loadHub(false), automationState(ticket)])
  const project = hub.projects.find((candidate) => candidate.ticket === ticket)
  const pr = project?.prs.find((candidate) => candidate.number === current)
  const opener = jobs.find((job) => prNumberOfUrl(job.result?.prUrl) === current)
  const openedBy = opener?.result?.prUrl
  const prSummary = earlier !== null && typeof opener?.result?.summary === 'string' ? opener.result.summary : ''
  const entry = project?.tickets.find((candidate) => candidate.id === ticket) ?? null
  const rollout = automation.rollouts.findLast((candidate) => candidate.number === current) ?? null
  const earlierTest = earlier === null ? undefined : testsOf(earlier, jobs).at(-1)
  const facts: FixFacts = {
    ticket,
    pr: current === null ? null : pr ? { number: current, state: pr.state, draft: pr.draft, url: pr.url } : { number: current, state: 'open', draft: false, url: typeof openedBy === 'string' ? openedBy : '' },
    rollout: rollout && { state: rollout.state, note: rollout.note, checks: rollout.checks },
    devTests: current === null ? [] : testsOf(current, jobs).map(devTestOf),
    ticketState: entry ? { name: entry.state, type: entry.stateType ?? '' } : null,
    watched: automation.settings.auto,
    retry: current === null ? 'none' : retryOf(current, jobs),
    earlier: earlier !== null && earlierTest ? { number: earlier, cases: devTestOf(earlierTest).cases, report: devTestOf(earlierTest).detail } : null,
  }
  return { ...fixProgress(facts), ticket, prSummary }
}

export const refix = async (id: string): Promise<FixProgress & { ticket: string; prSummary: string }> => {
  const { ticket, jobs, current } = await attemptsOf(id)
  const test = current === null ? undefined : testsOf(current, jobs).at(-1)
  if (!test || test.state !== 'done' || test.result?.fixed !== false) throw new HttpError(409, 'Only a fix whose dev test on demo failed can be fixed again')
  if (retryOf(current ?? 0, jobs) === 'running') throw new HttpError(409, 'A new fix is already running')
  const request = refixRequest(test)
  await requestJob(ticket, { kind: request.kind, subject: request.subject, input: request.input })
  return loadFixProgress(id)
}

export const watchFix = async (id: string): Promise<FixProgress & { ticket: string; prSummary: string }> => {
  const { ticket } = await fixOf(id)
  await watchNewProject(ticket)
  await pollProject(ticket)
  return loadFixProgress(id)
}
