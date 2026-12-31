import { titleOf } from '../work/work'
import { alertId, featureId, type ItemIds, type KnownItem } from './ids'
import { alertParts, bugParts, type BugParts, findingParts } from './itemBug'
import { barOf, featureParts, type FeatureParts, stackPrs, waitCandidate, waitingReviewsOf } from './itemFeature'
import { type BugPr, type Candidate, type ChildItem, type ChildStage, type ItemDetail, type ItemGroup, type ItemTone, type NextMove, type TodoRow, type WorkItemView, type WorkKindName } from './itemTypes'
import { bugTicketsOf, cardOfBug, findingsOf, prFactsOf, ticketIn, type WorkFacts, type World, worldIds } from './itemWorld'
import { ANSWERING, answeringOf, stageOfWork, workCandidate } from './itemWork'
import { earliestStage, mostBlocking, nextOf, prHref, pullId, stageOfPr, trackOf, viewOfPr } from './stage'
import { openedPlace, stateOfPr } from './outsidePrs'
import { toneOfPr } from './prTone'
import type { Job } from '../hub/jobs'
import type { OpenQuestion } from '../hub/openQuestions'
import { isFinished } from '../hub/hubFold'
import { asksPlace, guessPlace, textsOfWork } from './place'
import { skipText } from './featureCheck'

export interface Items {
  ids: ItemIds
  list: () => WorkItemView[]
  detail: (id: string) => ItemDetail | null
}

const EMPTY_PARTS: FeatureParts = { rows: [], stages: [], candidates: [], extra: [], independent: [], plan: [], waitingOn: [], finished: false, hasStack: false, demoCheck: null, verifySkipped: null }
// What Claude answers in the chat stands under Next, beside the real next step.
const answeringParts = (answering: boolean | undefined): FeatureParts => (answering ? { ...EMPTY_PARTS, extra: [ANSWERING] } : EMPTY_PARTS)
const CLOSED: NextMove = { who: 'nobody', tone: 'done', text: 'Closed', sub: '', action: null, more: [] }

const OPEN_BUG = 'Open the bug'
// The button does what the line says: a review opens the review. What only the bug's own page can do opens that page.
const openingOf = (candidate: Candidate, id: string): Pick<Candidate, 'action' | 'more'> => {
  const bug = { label: OPEN_BUG, do: 'open' as const, href: `?item=${encodeURIComponent(id)}` }
  return candidate.action?.do === 'open' && candidate.action.href ? { action: candidate.action, more: [bug] } : { action: bug, more: [] }
}

// The page shows the ticket id beside the title already.
const withoutId = (title: string, ticket: string | null) => {
  const rest = ticket && title.startsWith(ticket) ? title.slice(ticket.length).replace(/^[\s:·—–-]+/, '') : ''
  return rest || title
}

export const readItems = (world: World): Items => {
  const ids = worldIds(world)
  const works = new Map(world.work.map((item) => [item.id, item]))
  const repo = world.projects.flatMap((project) => project.prs)[0]?.repo ?? ''
  const reviews = waitingReviewsOf(world)
  const openQuestions = (world.questions ?? []).filter((question) => question.state === 'open')
  // A sub-ticket without a page of its own is asked about on the page of its project.
  const itemOfQuestion = (question: OpenQuestion) => {
    const id = ids.ofTicket(question.ticket)
    return ids.items.has(id) ? id : ids.resolve(featureId(question.project))
  }
  const questionsOfItem = (id: string) => openQuestions.filter((question) => itemOfQuestion(question) === id)
  const withQuestion = (id: string, next: NextMove): NextMove => {
    const [question] = questionsOfItem(id)
    return question ? { who: 'you', tone: 'you', text: 'Next: you, answer Claude’s question', sub: question.text, action: { label: 'Answer', do: 'question', data: { question: question.id } }, more: [] } : next
  }

  const bugPartsOf = (known: KnownItem): BugParts | null => {
    const item = known.workId ? (works.get(known.workId) ?? null) : null
    const place = known.ticket ? ticketIn(world, known.ticket) : null
    const project = known.project ?? place?.project.ticket ?? null
    const ticket = project === null ? null : (bugTicketsOf(world, world.projects.find((candidate) => candidate.ticket === project) ?? { ticket: project, title: '', url: '', tickets: [], prs: [], teamPrs: [], error: null }).find((bug) => bug.id === known.ticket) ?? null)
    if (ticket && project) return bugParts(world, ticket, project)
    if (item) return alertParts(world, item, place?.ticket ?? null)
    const findingId = findingIdOf(known)
    if (findingId) {
      const [, , jobId, index] = findingId.split(':')
      const job = world.jobs.find((candidate) => candidate.id === jobId)
      const found = job ? findingsOf(world, job)[Number(index)] : undefined
      if (!found) return null
      const parts = findingParts(found)
      // Its new ticket is in Linear, and the next read of Linear brings it here.
      return known.ticket ? { ...parts, stage: 'understand', candidate: { who: 'app', stage: 'understand', urgency: 1, what: `read ${known.ticket} from Linear`, sub: 'the ticket was just created' } } : parts
    }
    const alert = world.alerts.find((candidate) => alertMatches(candidate.link, known))
    return alert ? { stage: 'understand', candidate: { who: alert.handled ? 'others' : 'you', stage: 'understand', urgency: 2, what: alert.handled ? 'somebody looks at it in Slack' : 'look into it', at: alert.at, action: { label: 'Look into it', do: 'start' }, more: [{ label: 'Open the alert', do: 'open', href: alert.link }, { label: 'Not a bug', do: 'not-a-bug' }] }, finding: null, prs: [], finished: false } : null
  }

  const bugTicketOf = (known: KnownItem) => {
    const owner = known.project ?? (known.ticket ? ticketIn(world, known.ticket)?.project.ticket : null) ?? null
    const project = world.projects.find((candidate) => candidate.ticket === owner)
    const ticket = known.kind === 'bug' && project ? bugTicketsOf(world, project).find((bug) => bug.id === known.ticket) : undefined
    return project && ticket ? { project, ticket } : null
  }

  const peopleOf = (known: KnownItem) => {
    const ticket = bugTicketOf(known)?.ticket
    return ticket ? { assignee: ticket.assignee, creator: ticket.creator } : null
  }

  const STATE_RANK = { open: 0, closed: 1, merged: 1 }
  const prsOfBug = (item: KnownItem): BugPr[] => {
    const found = bugTicketOf(item)
    if (!found) return []
    const { project, ticket } = found
    const card = cardOfBug(world, ticket, project.ticket)
    const numbers = new Set([...ticket.prs, ...card.openPrs, ...card.mergedPrs])
    const own = project.prs.filter((pr) => numbers.has(pr.number) || pr.tickets.includes(ticket.id)).map((pr): BugPr => ({ number: pr.number, title: pr.title, href: prHref(pr), state: pr.state, author: null }))
    const theirs = project.teamPrs.filter((pr) => numbers.has(pr.number) || pr.tickets.includes(ticket.id)).map((pr): BugPr => ({ number: pr.number, title: pr.title, href: prHref(pr), state: pr.state, author: pr.author }))
    const known = new Set([...own, ...theirs].map((pr) => pr.number))
    // Claude just opened it, and the next read of GitHub brings its title.
    const fresh = [...card.openPrs, ...card.mergedPrs].filter((number) => !known.has(number)).map((number): BugPr => ({ number, title: `#${number}`, href: prHref(openedPlace(world.jobs, project.ticket, number) ?? { repo, number }), state: card.openPrs.includes(number) ? 'open' : 'merged', author: null }))
    return [...own, ...theirs, ...fresh].sort((a, b) => STATE_RANK[a.state] - STATE_RANK[b.state])
  }

  const alertMatches = (link: string, known: KnownItem) => {
    const id = alertId(link)
    return id !== null && (known.id === id || known.aliases.includes(id))
  }

  interface Parts {
    stage: ChildStage
    candidates: Candidate[]
    feature: FeatureParts
    finished: boolean
    waitingOn: string[]
    title: string
    updatedAt: string | null
    source: string | null
    escalation?: true
    error: string | null
    prCount: number
    tones: ItemTone[]
    children: ChildItem[]
  }

  const childOf = (known: KnownItem, parts: BugParts | null, title: string, isNew: boolean): ChildItem => {
    const next = withQuestion(known.id, parts?.candidate ? nextOf([parts.candidate]) : parts?.settled ? { ...CLOSED, tone: parts.stage === 'done' ? 'done' : 'moving', text: parts.settled } : CLOSED)
    return { id: known.id, kind: known.kind === 'task' ? 'task' : 'bug', title, ticket: known.ticket, stage: parts?.stage ?? 'understand', tone: next.tone, next: next.text, isNew }
  }

  // A bug found after you closed the feature does not open it: you are asked first (see `reopen.ts`).
  const foundAfter = (known: KnownItem, closedAt: string): boolean => {
    const job = findingIdOf(known)?.split(':')[2]
    const foundAt = known.ticket ? (ticketIn(world, known.ticket)?.ticket.createdAt ?? world.automation[known.project ?? '']?.known[known.ticket]?.firstSeenAt) : world.jobs.find((candidate) => candidate.id === job)?.finishedAt
    return foundAt != null && Date.parse(foundAt) > Date.parse(closedAt)
  }

  const childrenOf = (project: string, closedAt: string | null): { children: ChildItem[]; candidates: Candidate[]; openBug: boolean } => {
    const own = [...ids.items.values()].filter((known) => known.project === project || projectOfFinding(known) === project)
    const candidates: Candidate[] = []
    let openBug = false
    const children = own.flatMap((known): ChildItem[] => {
      if (known.kind === 'task') {
        const task = taskPartsOf(known)
        if (!task || improvementOf(known)?.item.ignored) return []
        return [{ id: known.id, kind: 'task', title: task.title, ticket: null, stage: task.stage, tone: task.candidates[0] ? nextOf(task.candidates).tone : 'done', next: task.candidates[0] ? nextOf(task.candidates).text : 'Finished', isNew: task.isNew }]
      }
      const parts = bugPartsOf(known)
      if (!parts) return []
      const found = !known.ticket
      if (!parts.finished && !(closedAt !== null && foundAfter(known, closedAt))) openBug = true
      // A dev-test finding is already one line for the whole report.
      if (parts.candidate && !found) candidates.push({ ...parts.candidate, row: { child: known.id }, what: known.ticket && !parts.candidate.what.includes(known.ticket) ? `${parts.candidate.what} · ${known.ticket}` : parts.candidate.what, sub: [titleOfKnown(known), parts.candidate.sub].filter(Boolean).join(' · '), ...openingOf(parts.candidate, known.id) })
      return [childOf(known, parts, titleOfKnown(known), !parts.finished && parts.stage === 'understand')]
    })
    return { children, candidates, openBug }
  }

  const findingIdOf = (known: KnownItem) => [known.id, ...known.aliases].find((id) => id.startsWith('bug:dt:'))
  const projectOfFinding = (known: KnownItem): string | null => world.jobs.find((job) => job.id === findingIdOf(known)?.split(':')[2])?.ticket ?? null

  const improvementOf = (known: KnownItem) => {
    const [, , project, id] = known.id.split(':')
    const item = world.improvements[project]?.find((candidate) => candidate.id === id)
    return item ? { item, project } : null
  }

  const taskPartsOf = (known: KnownItem): (Pick<Parts, 'stage' | 'candidates' | 'title' | 'updatedAt' | 'finished'> & { isNew: boolean; prs: number[] }) | null => {
    const found = improvementOf(known)
    if (!found) return null
    const { item, project } = found
    const jobs = world.jobs.filter((job) => job.ticket === project && job.subject === item.id)
    const last = jobs.findLast((job) => job.kind === 'research' || job.kind === 'build') ?? null
    const number = item.prUrl ? Number(/\/pull\/(\d+)/.exec(item.prUrl)?.[1] ?? NaN) : NaN
    const base = { title: item.title, updatedAt: item.updatedAt, isNew: item.news !== null, prs: Number.isFinite(number) ? [number] : [] }
    const end = (stage: ChildStage, candidate: Candidate | null, finished = false) => ({ ...base, stage, finished, candidates: candidate ? [candidate] : [] })
    if (item.status === 'built' || item.status === 'declined' || item.ignored) return end('done', null, true)
    if (last && (last.state === 'queued' || last.state === 'running')) return end(last.kind === 'build' ? 'build' : 'understand', { who: 'app', stage: last.kind === 'build' ? 'build' : 'understand', urgency: 1, what: last.kind === 'build' ? 'build it' : 'look into it', at: last.startedAt ?? last.createdAt, action: { label: 'Watch', do: 'watch', data: { job: last.id } } })
    // A closed PR built nothing, so the request is open again.
    if (Number.isFinite(number) && stateOfPr(world, number) !== 'closed') return prTask(end, number)
    if (last?.state === 'failed' && !last.seen) return end('understand', { who: 'you', stage: 'understand', urgency: 1, tone: 'stopped', what: 'try again: Claude stopped before the end', action: { label: 'Try again', do: 'retry', data: { job: last.id } } })
    if (item.waitingSince) return end('decide', { who: 'others', stage: 'decide', urgency: 2, what: 'a reply in the Slack thread', at: item.waitingSince })
    if (item.research) return end('decide', { who: 'you', stage: 'decide', urgency: 1, what: 'decide: build it or not', sub: 'the research is ready', at: item.researchedAt, action: { label: 'Build it', do: 'build' }, more: [{ label: 'Not now', do: 'not-a-bug' }] })
    return end('understand', { who: 'you', stage: 'understand', urgency: 2, what: 'look into it', sub: item.status === 'undecided' ? 'product has not settled it' : '', at: item.updatedAt, action: { label: 'Look into it', do: 'look-into' }, more: [{ label: 'Build it', do: 'build' }] })
  }

  const prTask = <T>(end: (stage: ChildStage, candidate: Candidate | null, finished?: boolean) => T, number: number): T => {
    const pr = world.projects.flatMap((project) => project.prs).find((candidate) => candidate.number === number)
    if (!pr && stateOfPr(world, number) === 'merged') return end('done', null, true)
    if (!pr) return end('review', { who: 'you', stage: 'review', urgency: 1, what: `review #${number}`, action: { label: `Review #${number}`, do: 'open', href: prHref({ repo, number }) } })
    const facts = prFactsOf(world, null, pr)
    const stage = stageOfPr(pr, facts, world.now)
    if (pr.state === 'merged' && facts.rollout === null && facts.check === null) return end('done', null, true)
    const view = viewOfPr(pr, facts, stage)
    return end(stage, { who: view.who, stage, urgency: view.urgency, what: view.verb ? `${view.verb} #${number}` : view.detail, sub: view.detail, action: view.action })
  }

  const titleOfKnown = (known: KnownItem): string => {
    const item = known.workId ? works.get(known.workId) : undefined
    if (known.ticket) {
      const ticket = ticketIn(world, known.ticket)?.ticket ?? world.automation[known.project ?? '']?.bugs.find((bug) => bug.id === known.ticket)
      if (ticket?.title) return ticket.title
    }
    if (item) return withoutId(titleOf(item), known.ticket)
    const findingId = findingIdOf(known)
    if (findingId) {
      const [, , jobId, index] = findingId.split(':')
      const job = world.jobs.find((candidate) => candidate.id === jobId)
      return (job && findingsOf(world, job)[Number(index)]?.bug.title) || 'A bug from the test on demo'
    }
    const alert = world.alerts.find((candidate) => alertMatches(candidate.link, known))
    return alert?.title ?? known.ticket ?? known.id
  }

  const featureOf = (known: KnownItem, item: WorkFacts | null): Parts => {
    const project = known.ticket ? (world.projects.find((candidate) => candidate.ticket.toUpperCase() === known.ticket) ?? null) : null
    const feature = featureParts(world, project, item)
    const ticket = project?.tickets.find((candidate) => candidate.id === project.ticket)
    const closedAt = ticket?.stateType === 'completed' && project?.reopened !== true ? (ticket.completedAt ?? null) : null
    const under = project ? childrenOf(project.ticket, closedAt) : { children: [], candidates: [], openBug: false }
    const wait = waitCandidate(world, known.ticket)
    // A person is asked something: the rest of the item is quiet until they answer, as on the Desk today.
    const quiet = wait?.who === 'others'
    const all = [...feature.candidates, ...under.candidates, ...(wait ? [wait] : [])]
    const back = known.ticket ? world.reopened?.[known.ticket] : undefined
    if (back && !world.jobs.some((job) => job.subject === back.by)) all.unshift({ who: 'you', stage: 'verify', urgency: 0, tone: 'stopped', what: back.isBug ? `look at ${back.by}, which reopened this` : 'look at what the check in production found', sub: back.text, at: back.at, action: { label: back.isBug ? 'Open the bug' : 'Open', do: 'open', href: back.isBug ? `?item=${encodeURIComponent(`bug:${back.by}`)}` : `?agent=${encodeURIComponent(back.by)}` } })
    const candidates = quiet && wait ? [wait, ...all.filter((candidate) => candidate.who === 'you' && candidate.urgency === 0).map((candidate) => candidate)] : all
    // What is stopped still asks for you while somebody is asked, so the line under Next says who else has the ball.
    const alsoWaits = quiet && wait && candidates.length > 1 ? [`waiting: ${wait.what}`] : []
    const unfinished = earliestStage(feature.stages)
    const own = item && feature.stages.every((stage) => stage === 'build' || stage === 'plan') && !(item.launch && feature.hasStack) ? stageOfWork(item) : null
    const open = own ?? (feature.hasStack ? unfinished : under.openBug ? 'verify' : project && project.prs.length > 0 ? 'done' : 'understand')
    const pulled = under.openBug || all.some((candidate) => candidate.stage === 'verify') ? 'verify' : 'done'
    const stage = feature.finished && !under.openBug ? 'done' : earliestStage([open, ...(open === 'done' ? [pulled as ChildStage] : [])])
    const settled = stage === 'done' && !feature.finished ? 'close' : stage
    const closing: Candidate[] = settled === 'close' && candidates.length === 0 && feature.waitingOn.length === 0 ? [{ who: 'you', stage: 'close', urgency: 2, what: 'close it', sub: feature.verifySkipped ? `every PR is merged · ${skipText(feature.verifySkipped)}` : feature.hasStack ? 'every PR is merged and checked' : '', action: { label: 'Close…', do: 'close' } }] : []
    // The PRs of its bugs have their own items, but they count as work of the project, as in the sidebar.
    const listed = new Set(feature.rows.map((row) => row.id))
    const ofBugs = (project?.prs ?? []).filter((pr) => pr.state !== 'closed' && !listed.has(pullId(pr)))
    const others: Candidate[] = feature.waitingOn.length > 0 && !candidates.some((candidate) => candidate.who === 'you' || candidate.who === 'app') ? [{ who: 'others', stage: 'close', urgency: 2, what: feature.waitingOn.join(' · ') }] : []
    return {
      stage: settled,
      candidates: feature.finished && !under.openBug ? [] : [...candidates, ...closing, ...others],
      feature: { ...feature, extra: [...alsoWaits, ...feature.extra, ...(item && answeringOf(item) ? [ANSWERING] : [])] },
      finished: feature.finished && !under.openBug,
      waitingOn: feature.waitingOn,
      // Linear may not have answered yet, and then a project's title is only its id; a task made a project still has its own words.
      title: ticket?.title || (project && project.title !== project.ticket ? project.title : '') || (item ? withoutId(titleOf(item), known.ticket) : (project?.title ?? known.ticket ?? known.id)),
      updatedAt: item?.updatedAt ?? null,
      source: project && !item ? 'started outside the app' : null,
      error: project?.error ?? null,
      prCount: feature.rows.filter((row) => row.kind === 'pr').length + ofBugs.length,
      tones: [...feature.rows.map((row) => row.tone), ...ofBugs.map(toneOfPr)],
      children: under.children,
    }
  }

  const bugOf = (known: KnownItem, item: WorkFacts | null): Parts | null => {
    const parts = bugPartsOf(known)
    if (!parts) return null
    const alert = world.alerts.find((candidate) => alertMatches(candidate.link, known))
    const channel = alert?.channel
    const wait = waitCandidate(world, known.ticket)
    return {
      stage: parts.stage,
      // While a person is asked, the bug is quiet, as the wait sheet promises; only what stopped still asks for you.
      candidates: [...(wait?.who === 'others' && parts.candidate?.tone !== 'stopped' ? [] : parts.candidate ? [parts.candidate] : []), ...(wait ? [wait] : [])],
      feature: answeringParts(parts.answering),
      finished: parts.finished,
      waitingOn: parts.candidate?.who === 'others' ? [parts.candidate.person ?? parts.candidate.what] : [],
      title: titleOfKnown(known),
      updatedAt: item?.updatedAt ?? parts.finding?.at ?? (known.ticket && known.project ? (world.automation[known.project]?.known[known.ticket]?.firstSeenAt ?? null) : (alert?.at ?? null)),
      source: channel ? `from Slack ${channel}` : item?.kind === 'alert' ? 'from Slack' : known.id.startsWith('bug:dt:') ? 'from the test on demo' : null,
      ...(alert?.escalation || item?.alertFrom?.escalation ? { escalation: true as const } : {}),
      error: null,
      prCount: parts.prs.length,
      tones: [],
      children: [],
    }
  }

  const partsOf = (known: KnownItem): Parts | null => {
    const item = known.workId ? (works.get(known.workId) ?? null) : null
    if (known.kind === 'bug') return bugOf(known, item)
    if (known.id.startsWith('task:imp:')) {
      const task = taskPartsOf(known)
      return task && { ...task, feature: EMPTY_PARTS, waitingOn: [], source: 'asked in Slack', error: null, prCount: task.prs.length, tones: [], children: [] }
    }
    if (known.kind === 'feature' && (known.ticket || item)) return featureOf(known, item)
    if (!item) return null
    const own = workCandidate(item, reviews, false, world.machines, world.now)
    const report = item.task?.report
    const number = report?.status === 'done' && report.prUrl ? Number(/\/pull\/(\d+)/.exec(report.prUrl)?.[1]) : null
    const base = { feature: answeringParts(answeringOf(item)), waitingOn: [], title: titleOf(item), updatedAt: item.updatedAt, source: null, error: null, tones: [], children: [] }
    if (number !== null && stateOfPr(world, number) === 'closed' && !own) return { ...base, stage: 'close', candidates: [{ who: 'you', stage: 'close', urgency: 2, what: 'close it', sub: `#${number} was closed without merging`, action: { label: 'Close…', do: 'close' } }], finished: false, prCount: 1 }
    if (number !== null) {
      const ended = prTask((stage, candidate, finished = false) => ({ stage, candidate, finished }), number)
      const candidate = ended.candidate && { ...ended.candidate, sub: report?.summary.split('\n')[0] ?? '' }
      return { ...base, stage: own ? (own.stage as ChildStage) : ended.stage === 'done' ? 'close' : ended.stage, candidates: own ? [own] : candidate ? [candidate] : [{ who: 'you', stage: 'close', urgency: 2, what: 'close it', sub: `#${number} is merged`, action: { label: 'Close…', do: 'close' } }], finished: false, prCount: 1 }
    }
    if (report?.status === 'done' && !own) return { ...base, stage: 'close', candidates: [{ who: 'you', stage: 'close', urgency: 2, what: 'read the report and close it', sub: report.summary.split('\n')[0], action: { label: 'Close…', do: 'close' } }], finished: false, prCount: 0 }
    return { ...base, stage: own?.stage ?? stageOfWork(item), candidates: own ? [own] : [], finished: false, prCount: 0 }
  }

  const kindOf = (known: KnownItem): WorkKindName => (known.kind === 'bug' || known.kind === 'task' || known.kind === 'idea' ? known.kind : 'feature')

  const viewOf = (known: KnownItem): { view: WorkItemView; parts: Parts } | null => {
    const parts = partsOf(known)
    if (!parts) return null
    const item = known.workId ? (works.get(known.workId) ?? null) : null
    const place = known.ticket ? ticketIn(world, known.ticket) : null
    const owner = known.kind === 'feature' ? known.ticket : known.project
    const archived = world.marks.archived[known.id] !== undefined || (known.id.startsWith('task:imp:') && improvementOf(known)?.item.ignored === true) || (item?.archived === true && !world.projects.some((project) => project.ticket === known.ticket))
    const hold = world.marks.holds[known.id]?.why ?? (known.ticket && known.project ? (world.automation[known.project]?.holds[known.ticket] ?? null) : null)
    const moves = nextOf(parts.candidates, parts.feature.extra)
    const shared = world.marks.holds[known.id] ? { ...moves, who: 'nobody' as const, tone: 'waiting' as const, text: `On hold: ${hold}`, action: { label: 'End the hold', do: 'end-hold' as const }, more: [] } : moves
    const open = archived || parts.finished ? { ...CLOSED, text: archived && world.marks.outcomes[known.id] ? `Closed · ${world.marks.outcomes[known.id]}` : CLOSED.text, sub: place ? `${place.ticket.id} is ${place.ticket.state}` : '' } : shared
    const home = item?.machine ?? (owner ? (world.places?.features[owner] ?? world.places?.usual) : undefined)
    const down = world.down?.find((machine) => machine.id === home)
    // The app cannot go on there, so the next move is yours: wait, or move it.
    const move = down && { label: 'Move to another machine…', do: 'open' as const, href: `?item=${encodeURIComponent(known.id)}&move=${encodeURIComponent(`item:${known.id}`)}` }
    const moved: NextMove = move && !archived && !parts.finished && parts.stage !== 'close' && (open.who === 'app' || open.who === 'you') ? { who: 'you', tone: 'stopped', text: `Next: you, wait or move it · ${down.name} does not answer`, sub: `Then ${open.text.replace(/^Next: /, '').replace(/^Next by itself/, 'by itself')}`, action: move, more: open.action ? [open.action] : [] } : move && !archived && !parts.finished ? { ...open, sub: [`${down.name} does not answer`, open.sub].filter(Boolean).join(' · '), more: [...open.more, move] } : open
    const next = withQuestion(known.id, moved)
    const group: ItemGroup = archived ? 'archived' : parts.finished ? 'finished' : next.who === 'others' ? 'waiting' : 'active'
    const tones = parts.tones.length > 0 ? parts.tones : [parts.finished ? ('done' as const) : next.tone]
    return {
      parts,
      view: {
        id: known.id,
        aliases: known.aliases,
        kind: kindOf(known),
        title: parts.title,
        ticket: known.kind === 'task' ? null : known.ticket,
        ticketState: place?.ticket.state ?? null,
        ticketUrl: place?.ticket.url || null,
        project: known.kind === 'feature' ? null : (known.project ?? projectOfFinding(known)),
        alsoUnder: known.alsoUnder,
        workId: known.workId,
        machine: item?.machineName ?? null,
        source: parts.source,
        ...(parts.escalation ? { escalation: true as const } : {}),
        stage: archived || parts.finished ? 'done' : parts.stage,
        track: trackOf(archived || parts.finished ? 'done' : parts.stage, parts.feature.verifySkipped ? { verify: skipText(parts.feature.verifySkipped) } : {}),
        next,
        bar: barOf(tones.map((tone) => ({ tone }))),
        prCount: parts.prCount,
        group,
        waitingOn: parts.waitingOn,
        auto: owner ? (world.automation[owner]?.settings.auto ?? null) : null,
        hold,
        updatedAt: parts.updatedAt,
        error: parts.error,
      },
    }
  }

  const upper = (text: string) => `${text.charAt(0).toUpperCase()}${text.slice(1)}`
  const todoOf = (candidates: readonly Candidate[]): TodoRow[] =>
    [...candidates].sort(mostBlocking).flatMap((candidate): TodoRow[] => (candidate.who !== 'you' ? [] : [candidate.row ?? { title: upper(candidate.what), detail: candidate.sub ?? '', tone: candidate.tone ?? 'you', action: candidate.action ?? null }]))

  return {
    ids,
    list: () => [...ids.items.values()].flatMap((known) => viewOf(known)?.view ?? []),
    detail: (id) => {
      const asked = /^(?:feature|bug):([A-Z][A-Z0-9]*-\d+)$/i.exec(id)?.[1]
      // A sub-ticket has no page of its own: its PRs and its state are on the page of its project.
      const parent = asked ? ticketIn(world, asked)?.project.ticket : undefined
      const known = ids.items.get(ids.resolve(id)) ?? (parent ? ids.items.get(ids.resolve(`feature:${parent}`)) : undefined)
      const found = known && viewOf(known)
      if (!found) return null
      const { view, parts } = found
      const project = view.ticket ? world.projects.find((candidate) => candidate.ticket === view.ticket) : undefined
      const work = known.workId ? works.get(known.workId) : undefined
      const place = work && asksPlace(work, view) ? guessPlace({ title: view.title, texts: textsOfWork(work) }, world.projects.map((candidate) => ({ ...candidate, finished: isFinished(candidate) }))) : null
      return {
        ...view,
        rows: parts.feature.rows,
        independent: parts.feature.independent,
        behind: parts.feature.plan.length > 0 ? { plan: parts.feature.plan, repo: project?.prs[0]?.repo ?? repo } : null,
        fixPrs: project ? project.prs.filter((pr) => pr.state !== 'closed').length - stackPrs(project).length : 0,
        children: parts.children,
        todo: view.kind === 'feature' && view.stage !== 'done' && !view.hold ? todoOf(parts.candidates) : [],
        tickets: (project?.tickets ?? []).map((ticket) => ({ id: ticket.id, title: ticket.title, state: ticket.state, stateType: ticket.stateType, url: ticket.url, bug: ticket.bug === true })),
        prs: prsOfBug(known),
        people: peopleOf(known),
        waitingReviews: reviews,
        place,
        demoCheck: parts.feature.demoCheck && { ...parts.feature.demoCheck, skipped: parts.feature.verifySkipped },
        questions: view.kind === 'feature' ? openQuestions.filter((question) => question.project === view.ticket || question.ticket === view.ticket) : questionsOfItem(view.id),
      }
    },
  }
}

export const jobsOfItem = (world: World, view: Pick<WorkItemView, 'id' | 'kind' | 'ticket' | 'project'>): Job[] => {
  if (view.kind === 'feature') return world.jobs.filter((job) => job.ticket === view.ticket)
  if (view.id.startsWith('task:imp:')) return world.jobs.filter((job) => job.ticket === view.project && job.subject === view.id.split(':')[3])
  if (view.kind !== 'bug' || !view.ticket) return []
  const ticket = view.ticket
  return world.jobs.filter((job) => job.subject === ticket || (job.kind === 'verify' && (job.input.bugs ?? '').split(/[\s,]+/).includes(ticket)) || (job.kind === 'chat' && job.input.bug === ticket) || (job.kind === 'ticket' && job.result?.id === ticket))
}
