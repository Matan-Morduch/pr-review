import { type HubPr, TICKET_ID } from '../../hub/hub'
import type { Job } from '../../hub/jobs'
import type { Place, Places } from '../projectOf'
import { shortPrTitle } from '../../lib/prTitle'
import type { RunRow } from './activityView'

export interface RunAbout {
  on: string
  // The ticket it works on, and the PR. The page shows where that belongs.
  about: string | null
  pr: string | null
}

export const aboutJob = (job: Pick<Job, 'subject' | 'input'>, prs: readonly Pick<HubPr, 'repo' | 'number' | 'title'>[], places: Pick<Places, 'nameOf'>): RunAbout => {
  const code = job.input.bug ?? job.subject
  const title = job.input.title && job.input.title !== code ? job.input.title : ''
  const number = /^#(\d+)$/.exec(code)?.[1]
  if (number) {
    const pr = prs.find((candidate) => candidate.number === Number(number))
    const bugs = (job.input.bugs ?? '').split(/[\s,]+/).filter((id) => TICKET_ID.test(id))
    return { on: [code, pr ? shortPrTitle(pr.title) : title].filter(Boolean).join(' '), about: bugs.length === 1 ? bugs[0] : null, pr: pr ? `${pr.repo}#${pr.number}` : null }
  }
  if (TICKET_ID.test(code)) return { on: title || places.nameOf(code) || code, about: code, pr: null }
  return { on: title || code, about: null, pr: null }
}

export const placeOfRunRow = (run: Pick<RunRow, 'about' | 'pr' | 'ticket'>, places: Places): Place => {
  const [repo, number] = (run.pr ?? '').split('#')
  const found = run.about ? places.of(run.about, run.ticket || null) : places.ofPr({ repo, number: Number(number) })
  return found.project || !run.ticket ? found : places.of(run.ticket)
}

// A sub-ticket no project lists is still placed: the event names the project it was done for.
export const placeOfEvent = (event: { ticket?: string; pr?: string; data?: Record<string, unknown> }, places: Places): Place => {
  const project = typeof event.data?.project === 'string' && TICKET_ID.test(event.data.project) ? event.data.project : ''
  return placeOfRunRow({ about: event.ticket ?? null, pr: event.pr ?? null, ticket: project }, places)
}
