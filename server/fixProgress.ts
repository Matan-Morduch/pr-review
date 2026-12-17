import { isEscalation, prNumberOf } from '../src/hub/automation.ts'
import { type Job, moveTargetOf, refixRequest } from '../src/hub/jobs.ts'
import type { HubPr } from '../src/hub/hub.ts'
import { samePerson } from '../src/hub/hubFold.ts'
import { type DevTestCase, fixAttempts, type FixFacts, fixOverview, type FixPrInput, type FixPrRow, type FixQueue, prNumberOfUrl, retryOf } from '../src/work/fixProgress.ts'
import { fixTicketOf } from '../src/work/work.ts'
import { automationState, livePr, type LivePr, pollProject, trackMergedFix, trackQueueMerge, watchStandaloneFix } from './automation.ts'
import { loadHub, qaCreatorIds } from './hub.ts'
import { listMergeQueue, type MergeEntry, onQueueMerged } from './mergeQueue.ts'
import { allJobs, requestJob } from './jobs.ts'
import { HttpError } from './store.ts'
import { trackedEscalations } from './trackedPrs.ts'
import { listWork, loadWork } from './work.ts'

const casesOf = (value: unknown): DevTestCase[] =>
  (Array.isArray(value) ? value : []).flatMap((entry: unknown) => {
    const item = entry as { title?: unknown; passed?: unknown; note?: unknown } | null
    return item && typeof item.title === 'string' && typeof item.passed === 'boolean' ? [{ title: item.title, passed: item.passed, note: typeof item.note === 'string' ? item.note : '' }] : []
  })


const DEV_TEST_STATES = new Set(['queued', 'running', 'done', 'failed'])

const testsOf = (number: number, jobs: Job[]) => jobs.filter((job) => job.kind === 'verify' && job.input.pr === String(number) && DEV_TEST_STATES.has(job.state))

const devTestOf = (job: Job): FixFacts['devTests'][number] => ({
  state: job.state as FixFacts['devTests'][number]['state'],
  fixed: typeof job.result?.fixed === 'boolean' ? job.result.fixed : null,
  detail: typeof job.result?.detail === 'string' ? job.result.detail : '',
  cases: casesOf(job.result?.cases),
})

const fixOf = async (id: string) => {
  const item = await loadWork(id)
  const ticket = fixTicketOf(item)
  if (!ticket || !item.fix) throw new HttpError(409, 'This investigation has no fix yet')
  const repo = /github\.com\/([^/]+\/[^/]+)\/pull\//.exec(item.fix.pr ?? '')?.[1] ?? 'anchor-g/mono'
  const jobs = (await allJobs()).filter((job) => job.ticket === ticket)
  const first = prNumberOf(item.fix.pr)
  const chain = first === null ? [] : fixAttempts(first, jobs)
  return { ticket, repo, jobs, chain, first, summary: item.fix.summary }
}

const queueOf = (entry: MergeEntry | undefined): FixQueue | null => (entry && entry.state !== 'merged' ? { stopped: entry.state === 'stopped' || entry.needsYou, note: entry.note } : null)

type FixView = { ticket: string; main: FixPrRow | null; rows: FixPrRow[] }

const stateOf = (live: LivePr | null, hubPr: HubPr | undefined): { state: 'open' | 'closed' | 'merged'; draft: boolean } | null => {
  if (live) return { state: live.merged_at ? 'merged' : live.state, draft: live.draft }
  return hubPr ? { state: hubPr.state, draft: hubPr.draft } : null
}

export const loadFixProgress = async (id: string): Promise<FixView> => {
  const { ticket, repo, jobs, chain, first, summary } = await fixOf(id)
  const hub = await loadHub(false)
  const project = hub.projects.find((candidate) => candidate.ticket === ticket)
  const [qa, marked] = await Promise.all([qaCreatorIds(), trackedEscalations()])
  const opened = new Map(jobs.flatMap((job) => (job.kind === 'fix' && prNumberOfUrl(job.result?.prUrl) !== null ? [[prNumberOfUrl(job.result?.prUrl) as number, job] as const] : [])))
  const linked = (project?.prs ?? []).filter((pr) => pr.repo === repo && pr.tickets.includes(ticket) && samePerson(pr.author, hub.viewer)).map((pr) => pr.number)
  const numbers = [...new Set([...chain, ...opened.keys(), ...linked])]
  const lives = new Map(await Promise.all(numbers.map(async (number) => [number, await livePr(repo, number).catch(() => null)] as const)))
  const before = await automationState(ticket)
  for (const live of lives.values()) if (live?.merged_at && !before.rollouts.some((rollout) => rollout.number === live.number)) await trackMergedFix(ticket, repo, live)
  const automation = await automationState(ticket)
  const queue = (await listMergeQueue()).entries.filter((candidate) => `${candidate.owner}/${candidate.repo}` === repo)
  const entry = project?.tickets.find((candidate) => candidate.id === ticket) ?? null
  const inputs = numbers.flatMap((number): FixPrInput[] => {
    const live = lives.get(number) ?? null
    const hubPr = project?.prs.find((candidate) => candidate.number === number)
    const state = stateOf(live, hubPr)
    if (!state) return []
    const place = chain.indexOf(number)
    const earlierNumber = place > 0 ? chain[place - 1] : null
    const earlierTest = earlierNumber === null ? undefined : testsOf(earlierNumber, jobs).at(-1)
    const rollout = automation.rollouts.findLast((candidate) => candidate.number === number) ?? null
    const url = live?.html_url ?? hubPr?.url ?? `https://github.com/${repo}/pull/${number}`
    const openerSummary = opened.get(number)?.result?.summary
    return [
      {
        number,
        url,
        title: live?.title ?? hubPr?.title ?? '',
        summary: number === first ? summary : typeof openerSummary === 'string' ? openerSummary : '',
        replacedBy: place >= 0 && place < chain.length - 1 ? chain[place + 1] : null,
        facts: {
          ticket,
          pr: { number, ...state, url },
          rollout: rollout && { state: rollout.state, note: rollout.note, checks: rollout.checks },
          devTests: testsOf(number, jobs).map(devTestOf),
          ticketState: entry ? { name: entry.state, type: entry.stateType ?? '' } : null,
          escalation: isEscalation(entry?.labels) || marked.includes(ticket),
          moveTo: moveTargetOf(entry?.creatorId, qa),
          watched: automation.settings.auto,
          queue: queueOf(queue.findLast((candidate) => candidate.number === number)),
          retry: retryOf(number, jobs),
          earlier: earlierNumber !== null && earlierTest ? { number: earlierNumber, cases: devTestOf(earlierTest).cases, report: devTestOf(earlierTest).detail } : null,
        },
      },
    ]
  })
  return { ticket, ...fixOverview(inputs) }
}

export const refix = async (id: string): Promise<FixView> => {
  const { ticket, jobs, chain } = await fixOf(id)
  const current = chain.at(-1) ?? null
  const test = current === null ? undefined : testsOf(current, jobs).at(-1)
  if (current === null || !test || test.state !== 'done' || test.result?.fixed !== false) throw new HttpError(409, 'Only a fix whose dev test on demo failed can be fixed again')
  if (retryOf(current, jobs) === 'running') throw new HttpError(409, 'A new fix is already running')
  const request = refixRequest(test)
  await requestJob(ticket, { kind: request.kind, subject: request.subject, input: request.input })
  return loadFixProgress(id)
}

export const watchFix = async (id: string): Promise<FixView> => {
  const { ticket } = await fixOf(id)
  await watchStandaloneFix(ticket, id)
  await pollProject(ticket)
  return loadFixProgress(id)
}

onQueueMerged(async ({ owner, repo, number }, mergeSha) => {
  const name = `${owner}/${repo}`
  const [{ items }, jobs] = await Promise.all([listWork(true), allJobs()])
  const fixed = items.find((item) => {
    const first = prNumberOf(item.fix?.pr)
    const ticket = fixTicketOf(item)
    if (first === null || !ticket || !item.fix?.pr?.toLowerCase().includes(`/${name.toLowerCase()}/pull/`)) return false
    return fixAttempts(first, jobs.filter((job) => job.ticket === ticket)).includes(number)
  })
  await trackQueueMerge(name, number, mergeSha, fixed ? fixTicketOf(fixed) : null)
})
