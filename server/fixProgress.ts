import { prNumberOf } from '../src/hub/automation.ts'
import { fixProgress, type FixFacts, type FixProgress } from '../src/work/fixProgress.ts'
import { fixTicketOf } from '../src/work/work.ts'
import { automationState, pollProject, watchNewProject } from './automation.ts'
import { loadHub } from './hub.ts'
import { allJobs } from './jobs.ts'
import { HttpError } from './store.ts'
import { loadWork } from './work.ts'

const DEV_TEST_STATES = new Set(['queued', 'running', 'done', 'failed'])

const fixOf = async (id: string): Promise<{ ticket: string; number: number | null }> => {
  const item = await loadWork(id)
  const ticket = fixTicketOf(item)
  if (!ticket || !item.fix) throw new HttpError(409, 'This investigation has no fix yet')
  return { ticket, number: prNumberOf(item.fix.pr) }
}

export const loadFixProgress = async (id: string): Promise<FixProgress & { ticket: string }> => {
  const { ticket, number } = await fixOf(id)
  const [hub, automation, jobs] = await Promise.all([loadHub(false), automationState(ticket), allJobs()])
  const project = hub.projects.find((candidate) => candidate.ticket === ticket)
  const pr = project?.prs.find((candidate) => candidate.number === number) ?? null
  const entry = project?.tickets.find((candidate) => candidate.id === ticket) ?? null
  const rollout = automation.rollouts.findLast((candidate) => candidate.number === number) ?? null
  const devTests = jobs
    .filter((job) => job.ticket === ticket && job.kind === 'verify' && job.input.pr === String(number) && DEV_TEST_STATES.has(job.state))
    .map((job) => ({ state: job.state as FixFacts['devTests'][number]['state'], fixed: typeof job.result?.fixed === 'boolean' ? job.result.fixed : null, detail: typeof job.result?.detail === 'string' ? job.result.detail : '' }))
  const facts: FixFacts = {
    ticket,
    pr: number === null ? null : pr ? { number, state: pr.state, draft: pr.draft } : null,
    rollout: rollout && { state: rollout.state, note: rollout.note, checks: rollout.checks },
    devTests,
    ticketState: entry ? { name: entry.state, type: entry.stateType ?? '' } : null,
    watched: automation.settings.auto,
  }
  return { ...fixProgress(facts), ticket }
}

export const watchFix = async (id: string): Promise<FixProgress & { ticket: string }> => {
  const { ticket } = await fixOf(id)
  await watchNewProject(ticket)
  await pollProject(ticket)
  return loadFixProgress(id)
}
