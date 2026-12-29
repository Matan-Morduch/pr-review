import { sliceWord } from '../../lib/prTitle'
import { describeRun } from '../../hub/agentsView'
import { sessionPrefix } from '../../work/sessions'
import type { OpenedSession } from '../../work/sessions'
import type { WorkKind } from '../../work/work'
import { runWhat } from './activityView'
import type { KnownSession } from './machineSessions'

export interface SessionSources {
  // Runs going on now, with the session each one runs in.
  runs: readonly { key: string; kind: string; sessionId: string | null }[]
  work: readonly {
    id: string
    kind: WorkKind
    title: string
    ticket: string | null
    machine: string
    sessionId: string | null
    previousSessions?: readonly string[]
    teamSessionId: string | null
    designOn?: string
    worktree: string | null
    sessions?: readonly OpenedSession[]
    slices: readonly { id: string; title: string }[]
    buildMarks?: Record<string, { pr?: number | null } | undefined>
  }[]
  teamMachine: string | null
  jobs: readonly { id: string; kind: string; ticket: string; sessionId?: string | null }[]
  leads: Record<string, { sessionId: string | null }>
  prs: readonly { repo: string; number: number; sessionId: string | null; worktree: string | null; machine: string; title: string | null; ticket: string | null }[]
  workRepo: string
}

const prHref = (repo: string, number: number) => `?pr=${encodeURIComponent(`${repo}#${number}`)}`
const ids = (...found: (string | null | undefined)[]): string[] => found.filter((one): one is string => typeof one === 'string' && one.length > 0)

const WORK_WHAT: Record<WorkKind, string> = { ticket: 'Feature', idea: 'Idea', alert: 'Alert', task: 'Task' }

const workSessions = (item: SessionSources['work'][number], teamMachine: string | null, repo: string): KnownSession[] => {
  const what = item.kind === 'ticket' && item.slices.length > 0 ? 'Claude on the project' : WORK_WHAT[item.kind]
  const base = { title: item.title, ticket: item.ticket, href: `?work=${item.id}` }
  const folders = [...(item.worktree ? [item.worktree] : []), `~/pr-review-work/${item.id}`]
  const main: KnownSession = { ...base, what, ids: ids(item.sessionId, ...(item.previousSessions ?? [])), folders, machine: item.machine }
  const team: KnownSession[] = item.teamSessionId ? [{ ...base, what: 'Claude reads the design', ids: [item.teamSessionId], folders: [], machine: item.designOn ?? teamMachine }] : []
  const sliceOf = new Map(item.slices.map((slice) => [`${sessionPrefix(item.ticket)}${slice.id.toLowerCase()}`, slice]))
  const built = (item.sessions ?? [])
    .filter((session) => !session.error)
    .map((session): KnownSession => {
      const slice = sliceOf.get(session.name)
      const pr = slice ? item.buildMarks?.[slice.id]?.pr : null
      const named = slice ? { what: sliceWord(slice.id), title: slice.title } : { what: 'Claude builds', title: session.name }
      return { ...named, ticket: item.ticket, href: pr ? prHref(repo, pr) : base.href, ids: [], folders: [`~/pr-review-work/sessions/${session.name}`, `~/pr-review-worktrees/${session.name}`], machine: session.machine }
    })
  return [main, ...team, ...built]
}

// Most telling first: a session id is matched to the first record that names it, so a run on a PR wins over the PR session it resumes.
export const knownSessions = (sources: SessionSources): KnownSession[] => {
  const prOf = new Map(sources.prs.map((pr) => [`${pr.repo}#${pr.number}`.toLowerCase(), pr]))
  const workTitles = Object.fromEntries(sources.work.map((item) => [item.id, item.title]))
  const jobOf = new Map(sources.jobs.map((job) => [job.id, job]))
  const jobSession = (job: SessionSources['jobs'][number], sessionId: string): KnownSession => ({ what: runWhat(`job:${job.kind}`), title: '', ticket: job.ticket, href: `?project=${job.ticket}`, ids: [sessionId], folders: [], machine: null })
  const runs = sources.runs.flatMap((run): KnownSession[] => {
    if (!run.sessionId) return []
    const job = jobOf.get(/^job:(.+)$/.exec(run.key)?.[1] ?? '')
    if (job) return [jobSession(job, run.sessionId)]
    const ref = /^(?:[a-z-]+:)?([^/:\s]+\/[^#\s]+)#(\d+)$/.exec(run.key)
    const pr = ref ? prOf.get(`${ref[1]}#${ref[2]}`.toLowerCase()) : undefined
    const where = describeRun(run.key, run.kind, workTitles)
    // A run the run list has no words for, on a PR, still belongs to that PR.
    const named = where.href === '?agents=1' && ref ? { title: runWhat(run.kind), subject: `#${ref[2]}`, href: prHref(ref[1], Number(ref[2])) } : where
    return [{ what: named.title, title: pr?.title ? `${named.subject} ${pr.title}` : named.subject, ticket: where.ticket ?? pr?.ticket ?? null, href: named.href, ids: [run.sessionId], folders: [], machine: null }]
  })
  const jobs = sources.jobs.flatMap((job): KnownSession[] => (job.sessionId ? [jobSession(job, job.sessionId)] : []))
  const leads = Object.entries(sources.leads).flatMap(([ticket, lead]): KnownSession[] => (lead.sessionId ? [{ what: 'Claude on the project', title: '', ticket, href: `?project=${ticket}`, ids: [lead.sessionId], folders: [], machine: null }] : []))
  const worktreeUses = new Map<string, number>()
  for (const pr of sources.prs) if (pr.worktree) worktreeUses.set(pr.worktree, (worktreeUses.get(pr.worktree) ?? 0) + 1)
  const prs = sources.prs.map(
    (pr): KnownSession => ({
      what: 'Claude on the pull request',
      title: pr.title ? `#${pr.number} ${pr.title}` : `#${pr.number}`,
      ticket: pr.ticket,
      href: prHref(pr.repo, pr.number),
      ids: ids(pr.sessionId),
      folders: pr.worktree && worktreeUses.get(pr.worktree) === 1 ? [pr.worktree] : [],
      machine: pr.machine,
    }),
  )
  return [...runs, ...jobs, ...leads, ...sources.work.flatMap((item) => workSessions(item, sources.teamMachine, sources.workRepo)), ...prs]
}
