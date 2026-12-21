import { isTestRepo, parseDevtest, scoreLine } from '../hub/devtest'
import { questionCardsOf } from '../hub/devtestQuestions'
import { type HubPr, type HubProject, restackPlan } from '../hub/hub'
import { isFinished, projectWait } from '../hub/hubFold'
import { type Wait, waitNote } from '../hub/waits'
import { type BuildRow, buildRows, mergeMarks, startedMarks } from '../work/buildProgress'
import { sliceSessionStates } from '../work/sessions'
import { planBlock } from '../work/planReview'
import { fixTicketOf } from '../work/work'
import type { BarSegment, Candidate, ChildStage, ItemTone, StackRow } from './itemTypes'
import { findingsOf, isFeatureDevtest, type ItemMarks, lastDevtest, prFactsOf, type WorkFacts, type World } from './itemWorld'
import { buildingSlices, reopens, waitsForRoom, workCandidate } from './itemWork'
import { prTitleParts, shortPrTitle } from '../lib/prTitle'
import { stackGraph } from './stackGraph'
import { featureId, workOfTicket } from './ids'
import { CHECK_WITHIN_MS, isChecked, prHref, pullId, stageOfPr, viewOfPr } from './stage'
import { type DemoCheck, demoCheckOf, type VerifySkip, verifySkipOf } from './featureCheck'


// A bug's fix belongs to the bug, not to the stack of its feature, and so does its E2E suite in playwright-e2e.
export const stackPrs = (project: HubProject | null): HubPr[] => {
  if (!project) return []
  const root = project.tickets.find((ticket) => ticket.id === project.ticket)
  return project.prs.filter((pr) => pr.state !== 'closed' && !isTestRepo(pr.repo) && (pr.bug !== true || root?.bug === true))
}

const slicesOf = (item: WorkFacts | null, project: HubProject | null): BuildRow[] => {
  if (!item || item.slices.length === 0) return []
  const prs = (project?.prs ?? []).map((pr) => ({ number: pr.number, title: pr.title, url: pr.url, headRef: pr.headRef, draft: pr.draft, state: pr.state, status: pr.status }))
  const marks = mergeMarks(startedMarks(item.launch?.started ?? []), item.buildMarks ?? {})
  const order = item.slices.map((slice) => slice.id)
  return buildRows(item.slices, marks, prs, item.running && item.step?.name === 'launch', sliceSessionStates(order, item.sessions ?? [], item.sessionsOpening, item.ticket, []))
}

const unbuilt = (slices: readonly BuildRow[], prs: readonly HubPr[]): BuildRow[] => slices.filter((row) => row.pr === null || !prs.some((pr) => pr.number === row.pr?.number))

export interface FeatureDone {
  at: string
  prs: number
}

// Every row merged: an open PR, or a planned slice that has no PR yet, is a row that is not.
const doneOf = (statuses: readonly string[], project: HubProject): FeatureDone | null => {
  const at = project.prs.filter((pr) => pr.state === 'merged' && !isTestRepo(pr.repo)).map((pr) => pr.mergedAt ?? '').sort().at(-1) ?? ''
  if (statuses.length === 0 || statuses.some((status) => status !== 'merged')) return null
  return { at, prs: statuses.length }
}

// The page asks you only for a fresh feature; Autopilot checks a done feature however long it waited in line.
const ASK_WITHIN_MS = 7 * CHECK_WITHIN_MS
const freshDone = (done: FeatureDone | null, now: number): FeatureDone | null => (done && now - Date.parse(done.at) <= ASK_WITHIN_MS ? done : null)

export const wholeFeatureDone = (project: HubProject, work: readonly WorkFacts[]): FeatureDone | null => {
  if (isFinished(project)) return null
  const chosen = workOfTicket(work.map((entry) => ({ id: entry.id, ticket: entry.ticket, fixTicket: entry.kind === 'alert' ? fixTicketOf(entry) : null, archived: entry.archived, createdAt: entry.createdAt })), project.ticket)
  const item = work.find((entry) => entry.id === chosen?.id) ?? null
  const prs = stackPrs(project)
  return doneOf([...prs.map((pr) => pr.status), ...unbuilt(slicesOf(item, project), prs).map(() => 'slice')], project)
}

// The page shows such a feature as Closed, On hold or Waiting, not as a check to run.
export const featureLeftAlone = (ticket: string, marks: Pick<ItemMarks, 'archived' | 'holds'>, waits: readonly Pick<Wait, 'ticket' | 'state'>[]): boolean =>
  marks.archived[featureId(ticket)] !== undefined || marks.holds[featureId(ticket)] !== undefined || waits.some((wait) => wait.ticket === ticket && wait.state === 'waiting')

const prRow = (world: World, project: HubProject, pr: HubPr, slice: string | null, place: { depth: number; blocks: number }): StackRow & { who: Candidate['who']; urgency: Candidate['urgency']; verb: string } => {
  const facts = { ...prFactsOf(world, project.ticket, pr), skipped: verifySkipOf(world.marks, project.ticket, pr.mergedAt) !== null }
  const stage = stageOfPr(pr, facts, world.now)
  const reason = pr.state === 'open' ? world.updatesStopped?.[pullId(pr)] : undefined
  const seen = viewOfPr(pr, facts, stage)
  const view = reason !== undefined && seen.who !== 'app' ? { ...seen, who: 'you' as const, urgency: 0 as const, tone: 'stopped' as const, statusText: 'Update stopped', detail: reason, filter: 'you' as const, verb: 'resolve the stopped update of', action: { label: 'Resolve', do: 'open' as const, href: prHref(pr) } } : seen
  const named = prTitleParts(pr.title)
  const label = slice ?? named.slice
  return {
    id: pullId(pr),
    kind: 'pr',
    label,
    title: named.slice === label ? named.text : shortPrTitle(pr.title),
    fullTitle: pr.title,
    mergedAt: pr.mergedAt,
    checked: pr.state === 'merged' && isChecked(facts, pr.mergedAt),
    repo: pr.repo,
    number: pr.number,
    parent: pr.parent,
    depth: place.depth,
    stage,
    status: pr.status,
    statusText: view.statusText,
    tone: view.tone,
    filter: view.filter,
    detail: view.detail,
    behind: view.filter !== 'merging' && pr.state === 'open' && (pr.behindParent || pr.onMergedParent === true),
    draft: pr.draft && pr.state === 'open',
    additions: pr.additions,
    deletions: pr.deletions,
    blocks: place.blocks,
    tickets: pr.tickets,
    action: view.action,
    href: prHref(pr),
    who: view.who,
    urgency: view.urgency,
    verb: view.verb,
  }
}

type FullRow = ReturnType<typeof prRow>

const SLICE_VIEW: Record<BuildRow['state'], { tone: ItemTone; text: string; who: Candidate['who'] }> = {
  waiting: { tone: 'waiting', text: 'Waiting', who: 'app' },
  building: { tone: 'moving', text: 'Building', who: 'app' },
  opening: { tone: 'moving', text: 'Starting', who: 'app' },
  session: { tone: 'moving', text: 'Building', who: 'app' },
  pr: { tone: 'moving', text: 'Building', who: 'app' },
  review: { tone: 'moving', text: 'Built', who: 'app' },
  done: { tone: 'moving', text: 'Built', who: 'app' },
  merged: { tone: 'done', text: 'Merged', who: 'nobody' },
  stopped: { tone: 'stopped', text: 'Stopped', who: 'you' },
  failed: { tone: 'stopped', text: 'Did not start', who: 'you' },
  blocked: { tone: 'stopped', text: 'Blocked', who: 'you' },
}

const minutes = (ms: number) => (ms < 60 * 60_000 ? `${Math.max(1, Math.round(ms / 60_000))} min` : `${Math.round(ms / (60 * 60_000))} h`)

const HALTED_WAIT = { paused: 'Autopilot is paused', cap: "today's Autopilot run cap is reached", budget: "today's Autopilot budget is used" }

const needsText = (needs: readonly string[]) => `waits for ${needs.join(' and ')} to open ${needs.length === 1 ? 'its PR' : 'their PRs'}`

// Why a slice that could start has not: the first reason that holds.
export const readyWait = (item: WorkFacts, halted: World['halted']): string => {
  const atOnce = item.launch?.parallel ?? 'fit'
  const building = buildingSlices(item)
  if (halted) return `ready · waits: ${HALTED_WAIT[halted]}`
  if (planBlock(item) !== null) return 'ready · waits: you approve the plan'
  if (atOnce !== 'fit' && building.length >= atOnce) return `ready · waits: ${building.length} of ${atOnce} at once used (${building.join(', ')} building)`
  if (item.launch?.noRoom) return 'ready · waiting for room on a machine'
  return 'ready · starts within 2 min'
}

const sliceRow = (row: BuildRow, all: readonly BuildRow[], item: WorkFacts, machineOf: (id: string) => string, now: number, halted: World['halted']): FullRow => {
  const launched = item.launch !== null
  const noRoom = row.state === 'failed' && waitsForRoom(item, row.slice.id)
  const again = row.state === 'stopped' && reopens(item, row.slice.id, now)
  const needs = row.slice.dependsOn.filter((id) => !all.some((other) => other.slice.id === id && other.pr !== null))
  // A build started before the app went on by itself waits for your click; one click and the rest follows.
  const isYours = item.launch?.mode === 'herdr' && !item.guided && row.state === 'waiting' && needs.length === 0
  const view = isYours ? { tone: 'you' as const, text: 'Ready', who: 'you' as const } : launched ? SLICE_VIEW[noRoom || again ? 'waiting' : row.state] : { tone: 'waiting' as const, text: 'Planned', who: 'nobody' as const }
  const session = item.sessions?.findLast((candidate) => !candidate.error && candidate.name.endsWith(`-${row.slice.id.toLowerCase()}`))
  const machine = session ? machineOf(session.machine) : null
  const waits = launched ? (needs.length > 0 ? needsText(needs) : isYours ? 'ready · the next ones start by themselves after it' : readyWait(item, halted)) : row.slice.dependsOn.length > 0 ? `needs ${row.slice.dependsOn.join(', ')}` : 'no dependencies'
  return {
    id: `slice:${item.id}:${row.slice.id}`,
    kind: 'slice',
    label: row.slice.id,
    title: row.slice.title,
    repo: null,
    number: null,
    parent: null,
    depth: 0,
    stage: launched ? 'build' : 'plan',
    status: 'slice',
    statusText: view.text,
    tone: view.tone,
    filter: view.who === 'you' ? 'you' : view.tone === 'moving' ? 'claude' : 'waiting',
    detail: noRoom ? 'ready · waiting for room on a machine' : again ? 'no session was opened for it · the app starts it again when a slot is free' : row.state === 'waiting' ? waits : (session && machine && row.state === 'session' ? `${machine} · building ${minutes(now - Date.parse(session.at))}` : [machine, row.note].filter(Boolean).join(' · ')) || (row.state === 'stopped' ? 'no session was opened for it' : 'building'),
    behind: false,
    draft: false,
    additions: 0,
    deletions: 0,
    blocks: all.filter((other) => other.slice.dependsOn.includes(row.slice.id)).length,
    tickets: [],
    action: view.who === 'you' ? { label: row.state === 'blocked' ? 'Answer' : isYours ? 'Build' : 'Start again', do: row.state === 'blocked' ? 'reply' : 'build', data: { slice: row.slice.id } } : null,
    href: null,
    ...(machine ? { machine } : {}),
    who: view.who,
    urgency: isYours ? 1 : 0,
    verb: row.state === 'blocked' ? 'answer Claude on' : isYours ? 'build' : 'restart',
  }
}

const nameOf = (row: Pick<StackRow, 'label' | 'number' | 'title'>) => [row.label, row.number === null ? '' : `#${row.number}`].filter(Boolean).join(' ') || row.title

const TONES: ItemTone[] = ['done', 'moving', 'you', 'stopped', 'waiting']
export const barOf = (rows: readonly Pick<StackRow, 'tone'>[]): BarSegment[] => TONES.map((tone) => ({ tone, count: rows.filter((row) => row.tone === tone).length })).filter((segment) => segment.count > 0)

export const waitingReviewsOf = (world: World): number => new Set(world.projects.flatMap((project) => project.prs.filter((pr) => pr.state === 'open' && (pr.status === 'ready' || pr.status === 'review')).map(pullId))).size

export interface FeatureParts {
  rows: StackRow[]
  stages: ChildStage[]
  candidates: Candidate[]
  extra: string[]
  independent: string[][]
  plan: { label: string; number: number; onto: string; merged: boolean; parent: string; parentNumber: number }[]
  waitingOn: string[]
  finished: boolean
  hasStack: boolean
  demoCheck: DemoCheck | null
  // Verify of the whole feature, skipped once all its PRs merged.
  verifySkipped: VerifySkip | null
}

// The merge queue brings its own PRs up to date, so a hand-made update starts above them.
export const updatePlan = (prs: HubPr[]) => restackPlan(prs.map((pr) => (pr.status === 'queued' ? { ...pr, behindParent: false, onMergedParent: false } : pr)))

const devtestCandidate = (world: World, project: HubProject, rows: readonly StackRow[], skipped: boolean): Candidate | null => {
  const job = lastDevtest(world, project.ticket)
  const newest = world.jobs.findLast((candidate) => candidate.ticket === project.ticket && isFeatureDevtest(candidate))
  const done = skipped ? null : freshDone(doneOf(rows.map((row) => row.status), project), world.now)
  if (done && newest?.stopped && newest.state === 'failed') return { who: 'you', stage: 'verify', urgency: 1, tone: 'stopped', what: 'start the dev test again: you stopped it', sub: 'The transcript is kept', at: newest.finishedAt, action: { label: 'Run…', do: 'run-menu' }, more: [{ label: 'Retry', do: 'retry', data: { job: newest.id } }] }
  if (job && (job.state === 'queued' || job.state === 'running')) {
    const byAutopilot = job.action === 'feature-check'
    const sub = [byAutopilot ? 'Autopilot started it' : '', job.state === 'queued' ? 'waiting for its turn' : 'plan, Playwright on demo, report'].filter(Boolean).join(' · ')
    return { who: 'app', stage: 'verify', urgency: 1, what: byAutopilot ? 'check the whole feature on demo' : 'dev test the feature on demo', sub, at: job.startedAt ?? job.createdAt, action: { label: 'Watch', do: 'watch', data: { job: job.id } } }
  }
  if (job && !job.seen && job.state === 'failed') return { who: 'you', stage: 'verify', urgency: 1, tone: 'stopped', what: 'look at the dev test that stopped', at: job.finishedAt, action: { label: 'Run…', do: 'run-menu' } }
  if (job?.state === 'done') {
    const report = parseDevtest(job.result)
    const open = findingsOf(world, job).filter((finding) => finding.ticket === null && !finding.dismissed).length
    const asked = world.jobs.some((candidate) => candidate.ticket === project.ticket && candidate.kind === 'ask' && candidate.createdAt > job.createdAt)
    const marks = (world.devtestQuestions ?? []).filter((mark) => mark.project === project.ticket)
    const questions = asked || !report ? 0 : questionCardsOf(job, report.questions, marks, world.jobs, []).filter((card) => card.state === 'open').length
    if (report && (open > 0 || (questions > 0 && !job.seen))) {
      const what = open > 0 ? `go through ${open} bug${open === 1 ? '' : 's'} of the dev test` : `answer ${questions} question${questions === 1 ? '' : 's'} of the dev test`
      return { who: 'you', stage: 'verify', urgency: 2, what, sub: scoreLine(report), at: job.finishedAt, action: { label: 'Open the report', do: 'report', data: { job: job.id } } }
    }
  }
  const tested = done !== null && job !== null && job.state === 'done' && (job.startedAt ?? job.createdAt) > done.at
  if (!done || tested) return null
  return { who: 'you', stage: 'verify', urgency: 2, what: 'check the whole feature on demo', sub: `All ${done.prs} PRs merged`, at: done.at, action: { label: 'Run…', do: 'run-menu' }, more: [{ label: 'Skip the demo check', do: 'skip-check' }] }
}

export const restackWords = (pr: string, parent: string) => `${pr} still contains ${parent}'s commits; restack to see only ${pr}'s changes`

const behindCandidate = (world: World, project: HubProject, plan: FeatureParts['plan'], rows: readonly StackRow[]): Candidate | null => {
  const first = plan[0]
  if (!first) return null
  const position = rows.findIndex((row) => row.number === first.number)
  const more = plan.length > 1 ? `${plan.length} PRs move` : ''
  if (first.merged) {
    const short = (number: number, label: string) => rows.find((row) => row.number === number)?.label || label
    const what = `restack ${first.label} on ${first.onto} (${first.parent} merged)`
    const sub = [restackWords(short(first.number, first.label), short(first.parentNumber, first.parent)), more].filter(Boolean).join(' · ')
    const byItself = world.automation[project.ticket]?.settings.auto === true && world.restack?.[project.ticket] === 'self' && world.halted === null
    return byItself ? { who: 'app', stage: 'review', urgency: 1, what, sub: `${sub} · Autopilot does it`, position, action: { label: 'Watch…', do: 'update-stack' } } : { who: 'you', stage: 'review', urgency: 1, what, sub, position, action: { label: 'Restack…', do: 'update-stack' } }
  }
  return { who: 'you', stage: 'review', urgency: 1, what: `update the stack · ${first.label} is behind ${first.onto}`, sub: more, position, action: { label: 'Update the stack…', do: 'update-stack' } }
}

export const featureParts = (world: World, project: HubProject | null, item: WorkFacts | null): FeatureParts => {
  const prs = stackPrs(project)
  const slices = slicesOf(item, project)
  const sliceOf = new Map(slices.flatMap((row) => (row.pr ? [[row.pr.number, row.slice.id] as const] : [])))
  const graph = stackGraph(prs)
  const byId = new Map(prs.map((pr) => [pullId(pr), pr]))
  const prRows = project ? graph.order.flatMap((id) => {
    const pr = byId.get(id)
    return pr ? [prRow(world, project, pr, sliceOf.get(pr.number) ?? null, { depth: graph.nodes.get(id)?.depth ?? 0, blocks: graph.blocks(id) })] : []
  }) : []
  const pending = item ? unbuilt(slices, prs).map((row) => sliceRow(row, slices, item, (id) => world.machines[id] ?? id, world.now, world.halted)) : []
  const labelOf = (pr: { number: number }) => nameOf([...prRows, ...pending].find((row) => row.number === pr.number) ?? { label: '', number: pr.number, title: '' })
  // A draft on an open parent is built; what it waits for is the parent's review.
  const full = [...prRows.map((row) => (row.statusText === 'Waiting' && row.parent !== null && row.tone === 'waiting' ? { ...row, detail: `its review waits for ${labelOf({ number: row.parent })}` } : row)), ...pending]
  const byRepo = [...new Set(prs.map((pr) => pr.repo))].map((repo) => prs.filter((pr) => pr.repo === repo))
  const plan = byRepo.flatMap(updatePlan).map((step) => ({ label: labelOf(step.pr), number: step.pr.number, onto: step.ontoMerged ? step.onto.baseRef : labelOf(step.onto), merged: step.ontoMerged === true, parent: labelOf(step.onto), parentNumber: step.onto.number }))

  // Its diff still repeats the merged parent: reviewing it waits for the restack.
  const repeatsParent = new Set(plan.filter((step) => step.merged).map((step) => step.number))
  const candidates = full.flatMap((row, position): Candidate[] =>
    row.who === 'nobody' || row.verb === '' || (row.number !== null && repeatsParent.has(row.number) && (row.status === 'review' || row.status === 'ready')) ? [] : [{ who: row.who, stage: row.stage, urgency: row.urgency, what: `${row.verb} ${nameOf(row)}`, blocks: row.who === 'you' ? row.blocks : 0, position, action: row.action, tone: row.who === 'you' && row.tone === 'stopped' && !row.behind ? 'stopped' : undefined, sub: row.status === 'asks' ? '' : row.status === 'slice' ? row.detail : '' }],
  )
  const launched = item?.launch !== null && item?.launch !== undefined
  // Slices that only wait are one line for the build, not one each.
  const build = candidates.filter((candidate) => candidate.who === 'app' && candidate.stage === 'build')
  const halted = world.halted !== null && !item?.running && pending.some((row) => row.detail.startsWith('ready'))
  const buildLine: Candidate[] = launched && build.length > 0 && pending.length > 0 ? halted ? [{ who: 'you', stage: 'build', urgency: 1, what: 'let the build go on', sub: `${HALTED[world.halted ?? 'paused']}, so no new slice starts`, action: { label: 'Open Activity', do: 'open', href: '?at=activity' } }] : [{ who: 'app', stage: 'build', urgency: 0, what: `build ${pending.length === 1 ? pending[0].label : `${pending.length} slices`}`, sub: buildNote(pending), action: { label: 'Watch', do: 'watch' } }] : []
  const own = item ? workCandidate(item, waitingReviewsOf(world)) : null
  const move = project ? behindCandidate(world, project, plan, full) : null
  const allMerged = project ? doneOf(full.map((row) => row.status), project) : null
  const verifySkipped = project && allMerged ? verifySkipOf(world.marks, project.ticket, allMerged.at) : null
  const devtest = project ? devtestCandidate(world, project, full, verifySkipped !== null) : null
  const finished = project !== null && isFinished(project)
  const waitingOn = project && !finished ? (projectWait(project, world.viewer) ?? []) : []
  const rows = full.map(({ who: _who, urgency: _urgency, verb: _verb, ...row }) => row)
  const merged = rows.filter((row) => row.status === 'merged').length
  const merging = rows.filter((row) => row.filter === 'merging').length
  return {
    rows,
    stages: rows.map((row) => row.stage),
    candidates: [...candidates.filter((candidate) => !build.includes(candidate)), ...buildLine, ...(own ? [own] : []), ...(move ? [move] : []), ...(devtest ? [devtest] : [])],
    extra: [merged > 0 ? `${merged} merged` : '', merging > 0 ? `${merging} merging` : '', candidates.some((candidate) => candidate.who === 'you') && pending.length > 0 && launched ? buildNote(pending) : ''].filter(Boolean),
    independent: sideBySide(rows),
    plan,
    waitingOn,
    finished,
    hasStack: rows.length > 0,
    demoCheck: project ? demoCheckOf(world.marks, project.ticket, item?.demoCheckAdvice ?? null) : null,
    verifySkipped,
  }
}

// PRs on the same parent do not need each other, so they can be reviewed side by side.
const sideBySide = (rows: readonly StackRow[]): string[][] => {
  const groups = new Map<string, string[]>()
  for (const row of rows) {
    if (row.kind !== 'pr' || row.stage !== 'review' || row.parent === null) continue
    const parent = `${row.repo}#${row.parent}`
    groups.set(parent, [...(groups.get(parent) ?? []), row.id])
  }
  return [...groups.values()].filter((group) => group.length > 1)
}

const HALTED = { paused: 'Autopilot is paused', cap: 'The daily cap of runs is reached', budget: "Today's budget is reached" }

const buildNote = (rows: readonly StackRow[]) => {
  const building = rows.filter((row) => row.tone === 'moving').length
  const room = rows.filter((row) => row.detail.endsWith('room on a machine')).length
  const again = rows.filter((row) => row.detail.startsWith('no session was opened') && row.tone === 'waiting').length
  const ready = rows.filter((row) => row.detail.startsWith('ready')).length - room
  const waiting = rows.length - building - room - ready - again
  const slots = rows.find((row) => row.detail.startsWith('ready · waits: ') && row.detail.includes('at once used'))?.detail.replace('ready · waits: ', '')
  return [building > 0 ? `${building} building` : '', ready > 0 ? `${ready} ready to start${slots ? `, ${slots}` : ''}` : '', again > 0 ? `${again} to open again` : '', room > 0 ? `${room} waiting for room on a machine` : '', waiting > 0 ? `${waiting} waiting on the slice they need` : ''].filter(Boolean).join(' · ')
}

export const waitCandidate = (world: World, ticket: string | null): Candidate | null => {
  const wait = ticket === null ? undefined : world.waits.find((candidate) => candidate.ticket === ticket)
  if (!wait) return null
  const note = waitNote(wait, new Date(world.now)).replace(`${wait.reason} · `, '')
  if (wait.state === 'waiting') return { who: 'others', stage: 'verify', urgency: 0, what: wait.reason, sub: note, at: wait.since, ...(wait.thread ? { action: { label: 'Open the thread', do: 'open', href: wait.thread } } : {}) }
  return { who: 'you', stage: 'verify', urgency: 0, what: wait.state === 'answered' ? `read the answer from ${wait.reply?.who ?? 'them'}` : 'no answer yet, send a ping', sub: note, at: wait.reply?.at ?? wait.until, action: { label: wait.state === 'answered' ? 'Read the answer' : 'Open the ping', do: 'reply', data: { wait: wait.ticket } } }
}
