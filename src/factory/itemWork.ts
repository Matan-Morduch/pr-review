import { decisionsOf, type DecisionScope, openDecisions, unsentDecisions } from '../work/decisions'
import { openAudits } from '../work/buildGate'
import { planBlock, planReview, REVIEW_PARTS, reviewLine } from '../work/planReview'
import { commandRunOf } from '../work/runAsYou'
import { builtInSessions, taskStartedAt, waitingStep } from '../work/task'
import { isOpening, waitsUnder, waitText } from '../work/waiting'
import { type AtOnce, STEP_LABEL, staleAfterDesign, unreadDesign, type WorkItem } from '../work/work'
import type { WorkFacts } from './itemWorld'
import type { Candidate, ChildStage, ItemAction } from './itemTypes'

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`
const act = (label: string, name: ItemAction['do'], data?: Record<string, string>): ItemAction => ({ label, do: name, ...(data ? { data } : {}) })

const isBuilt = (item: WorkItem) => item.launch !== null

// Working the answers in empties the cards, so the conversation is what still knows they were answered.
const isDecided = (item: WorkItem) => item.ideaDecisions.questions.length === 0 && item.messages.some((message) => message.role === 'claude' && message.step === 'idea-decide' && !message.failed)

export const stageOfWork = (item: WorkItem): ChildStage => {
  if (item.kind === 'idea') return item.ideaDecisions.questions.length > 0 || item.ticketDraft || isDecided(item) ? 'decide' : 'understand'
  if (item.kind === 'task') {
    const report = item.task?.report
    if (report?.status === 'done') return report.prUrl ? 'review' : 'done'
    return taskStartedAt(item) || item.stage === 'work' ? 'build' : item.task ? 'decide' : 'understand'
  }
  if (isBuilt(item)) return 'build'
  if (item.slices.length > 0 || item.audits.length > 0) return 'plan'
  if (item.step?.name === 'plan' || item.step?.name === 'split') return 'plan'
  return item.questions.length > 0 || item.specDir ? 'decide' : 'understand'
}

const DOING: Partial<Record<string, string>> = {
  design: 'read the design',
  understand: 'understand it',
  specify: 'write the spec',
  clarify: 'find the open points',
  answer: 'write your answers into the spec',
  plan: 'write the plan and check it',
  split: 'split the plan into parts',
  launch: 'build',
  ask: 'answer you',
  'idea-decide': 'work your answers into the idea',
  'idea-ticket': 'draft the ticket',
  'create-ticket': 'create the ticket in Linear',
  'task-plan': 'write the plan',
  'task-run': 'do the task',
  investigate: 'look for the cause, without changing anything',
  fix: 'fix it, with a test first',
  reply: 'send the reply',
  'resolve-reply': 'draft the reply',
  check: 'compare spec, design and Slack',
  close: 'close the alert',
}

const ON_TEAM = new Set(['design', 'check'])

export const ANSWERING = 'Claude is answering your question'
// A question asked in the chat moves nothing: the item stays where its PRs, demo and dev test put it. An idea grows by the talk itself.
export const asksAside = (item: WorkFacts) => item.kind !== 'idea' && item.step?.name === 'ask'
export const answeringOf = (item: WorkFacts): boolean => asksAside(item) && (item.running || item.teamRunning)

export const runningOf = (item: WorkFacts): Candidate | null =>
  (item.running || item.teamRunning) && item.step && !asksAside(item)
    ? { who: 'app', stage: stageOfWork(item), urgency: 0, what: DOING[item.step.name] ?? STEP_LABEL[item.step.name], sub: ON_TEAM.has(item.step.name) ? 'on the team machine' : `on ${item.machineName}`, at: item.step.startedAt, action: act('Watch', 'watch') }
    : null

const failedOf = (item: WorkFacts): Candidate | null =>
  !item.running && item.step?.status === 'error' && !asksAside(item)
    ? { who: 'you', stage: stageOfWork(item), urgency: 0, tone: 'stopped', what: `try again to ${lowerFirst(STEP_LABEL[item.step.name])}`, sub: item.step.error?.split('\n')[0] ?? '', at: item.step.finishedAt, action: act('Try again', 'retry') }
    : null

const lowerFirst = (text: string) => text.charAt(0).toLowerCase() + text.slice(1)

const cardsOf = (item: WorkFacts, scope: DecisionScope, waits: string): Candidate | null => {
  const set = decisionsOf(item, scope)
  const open = openDecisions(set).length
  const unsent = unsentDecisions(set)
  if (open === 0 && unsent === 0) return null
  const total = set.questions.filter((question) => !set.answers.some((answer) => answer.id === question.id && answer.sentAt !== null)).length
  return {
    who: 'you',
    stage: scope === 'plan' ? 'plan' : 'decide',
    urgency: 0,
    what: scope === 'plan' ? `answer ${plural(total, 'question')} before building` : `settle ${plural(total, 'question')}`,
    sub: unsent > 0 ? `${unsent} answered · ${open === 0 ? 'ready to send' : `${open} open`}` : waits,
    at: item.step?.finishedAt ?? item.updatedAt,
    action: unsent > 0 ? act(`Write answers (${unsent})`, 'send-answers', { scope }) : act('Answer', 'answer', { scope }),
  }
}

const reviewCandidate = (item: WorkFacts, review: ReturnType<typeof planReview>): Candidate =>
  review.reviewed === REVIEW_PARTS.length
    ? { who: 'you', stage: 'plan', urgency: 1, what: 'approve the plan', sub: 'every part looks good', at: item.updatedAt, action: act(item.launch ? 'Approve' : 'Approve and build', 'approve-build') }
    : { who: 'you', stage: 'plan', urgency: 1, what: 'review the plan', sub: `${reviewLine(review)} · the build starts after you approve it`, at: item.updatedAt, action: act('Review the plan', 'review-plan') }

const featureWork = (item: WorkFacts, waitingReviews: number): Candidate | null => {
  const unread = !isBuilt(item) && unreadDesign(item).length > 0
  const withDesign = (urgent: Candidate): Candidate => (unread ? { ...urgent, more: [...(urgent.more ?? []), act('Read the design', 'read-design')] } : urgent)
  const design: Candidate | null = unread ? { who: 'you', stage: stageOfWork(item), urgency: 1, what: 'let Claude read the design', sub: 'Claude has not read the design yet', at: item.updatedAt, action: act('Read it now', 'read-design') } : null
  const stale = staleAfterDesign(item)
  if (stale && !design) return { who: 'you', stage: stageOfWork(item), urgency: 1, what: stale === 'plan' ? 'update the spec and the plan' : 'update the spec', sub: `The design was read after the ${stale === 'plan' ? 'spec and the plan' : 'spec'}, so they may not match it`, at: item.designReadAt ?? item.updatedAt, action: act(stale === 'plan' ? 'Update the spec and plan' : 'Update the spec', 'sync-spec'), more: [act('Keep them as they are', 'keep-spec')] }
  const cards = cardsOf(item, 'clarify', 'the build waits on them') ?? cardsOf(item, 'plan', 'the build waits on it')
  if (cards) return withDesign(cards)
  if (item.slices.length > 0) {
    const review = planReview(item)
    const reviewing = review.state === 'reviewing' ? reviewCandidate(item, review) : null
    if (isBuilt(item)) return reviewing ? { ...reviewing, stage: 'build', urgency: 0, sub: `${reviewLine(review)} · no new part starts until you approve; parts that started go on` } : null
    const open = openAudits(item).length
    if (open > 0) return withDesign({ who: 'you', stage: 'plan', urgency: 0, what: `answer ${plural(open, 'open check')} before building`, sub: 'the build waits on it', at: item.updatedAt, action: act('Answer', 'answer', { scope: 'plan' }) })
    if (design) return design
    if (reviewing) return reviewing
    const waiting = waitingReviews > 0 ? ` · ${plural(waitingReviews, 'PR')} already wait${waitingReviews === 1 ? 's' : ''} for your review` : ''
    return { who: 'you', stage: 'plan', urgency: 1, what: 'start the build', sub: `${plural(item.slices.length, 'part')} planned${waiting}`, at: item.updatedAt, action: act(`Build ${plural(item.slices.length, 'part')}`, 'build') }
  }
  if (design) return design
  const step = nextStepOf(item)
  if (!step) return null
  const started = item.started || item.step !== null
  return { who: 'you', stage: stageOfWork(item), urgency: 1, what: started ? `go on: ${DOING[step] ?? step}` : 'start it', at: item.updatedAt, action: act(started ? 'Go on' : 'Start', 'continue', { step }) }
}

// The planning steps of a feature in order. Null when it waits for you or has its slices.
export const nextStepOf = (item: WorkItem): 'understand' | 'specify' | 'plan' | 'split' | null => {
  if (item.kind !== 'ticket' || item.slices.length > 0 || staleAfterDesign(item)) return null
  if (['clarify', 'plan'].some((scope) => openDecisions(decisionsOf(item, scope as DecisionScope)).length > 0 || unsentDecisions(decisionsOf(item, scope as DecisionScope)) > 0)) return null
  if (item.audits.length > 0) return 'split'
  if (item.specDir || item.questions.length > 0) return 'plan'
  return item.understand ? 'specify' : 'understand'
}

const ideaWork = (item: WorkFacts): Candidate => {
  const base = { who: 'you' as const, urgency: 2 as const, at: item.updatedAt }
  if (item.ticketDraft) return { ...base, stage: 'decide', urgency: 1, what: 'read the ticket draft', sub: 'nothing is sent yet', action: act('Open the draft', 'review-draft') }
  const set = item.ideaDecisions
  if (set.questions.length > 0) {
    const open = openDecisions(set).length
    const unsent = unsentDecisions(set)
    if (open > 0 || unsent > 0) return { ...base, stage: 'decide', urgency: 1, what: `settle ${plural(set.questions.length, 'question')}, then draft a ticket`, sub: unsent > 0 ? `${unsent} answered${open > 0 ? ` · ${open} open` : ''}` : `${open} open`, action: open > 0 ? act('Answer', 'answer', { scope: 'idea' }) : act('Draft ticket', 'draft-ticket') }
  }
  if (set.questions.length > 0 || isDecided(item)) return { ...base, stage: 'decide', what: 'draft a ticket', sub: 'the idea page is ready', action: act('Draft ticket', 'draft-ticket'), more: [act('List the questions to settle', 'cards')] }
  const open = item.idea?.open.length ?? 0
  return { ...base, stage: 'understand', what: 'keep talking, or ask for the questions to settle', sub: open > 0 ? `${plural(open, 'open question')} · nobody is building yet` : 'nobody is building yet', action: act('List the questions to settle', 'cards') }
}

const firstSentence = (text: string): string => text.trim().split('\n')[0].match(/^.+?[.!?](?=\s|$)/)?.[0] ?? text.trim().split('\n')[0]

const taskWork = (item: WorkFacts, hasPrs: boolean, machines: Readonly<Record<string, string>>, now: number): Candidate | null => {
  const task = item.task
  const base = { at: item.step?.finishedAt ?? item.updatedAt }
  if (!task) return { ...base, who: 'you', stage: 'understand', urgency: 1, what: 'ask for a plan', action: act('Plan it', 'continue', { step: 'task-plan' }) }
  const asks = task.plan.filter((step) => step.asksFirst).length
  if (!taskStartedAt(item)) return { ...base, who: 'you', stage: 'decide', urgency: 1, what: 'approve the plan', sub: [plural(task.plan.length, 'step'), asks > 0 ? `${asks} ask${asks === 1 ? 's' : ''} you first` : ''].filter(Boolean).join(' · '), action: act('Approve and start', 'approve-plan') }
  const report = task.report
  if (report?.status === 'waiting') {
    const command = commandRunOf(task)
    if (command?.status === 'running') return { ...base, who: 'app', stage: 'build', urgency: 0, what: 'run the command you allowed', action: act('Watch', 'watch') }
    const at = waitingStep(task.plan, task.reached)
    const choice = !report.runAsYou && (report.options?.length ?? 0) > 0
    const sub = report.runAsYou ? 'It runs a command as you' : choice ? firstSentence(report.summary) || report.waitingFor : report.waitingFor
    return { ...base, who: 'you', stage: 'build', urgency: 0, what: choice ? 'choose how to go on' : `${at < 0 ? 'it' : `step ${at + 1}`} needs your yes`, sub, action: report.runAsYou ? act('See the command', 'run-as-you') : choice ? act('Choose', 'choose') : act('Yes, go on', 'go-on') }
  }
  if (report?.status === 'blocked') return { ...base, who: 'you', stage: 'build', urgency: 0, tone: 'stopped', what: 'it is stuck', sub: report.summary.split('\n')[0], action: act('Tell Claude how', 'reply') }
  if (report?.status === 'done') return null
  const waiting = item.waiting ?? []
  const why = waiting.find((session) => !isOpening(session))?.why
  if (waiting.length > 0 && !report && !hasPrs) return { ...base, who: 'app', stage: 'build', urgency: 1, what: 'build it', sub: why ? waitText(why, (id) => machines[id] ?? id, now) : 'Claude is starting', action: act('Watch', 'watch') }
  const sessions = builtInSessions(item)
  // Its sessions build it: once it has pull requests, those say what comes next.
  if (sessions > 0 && !report) return hasPrs ? null : { ...base, who: 'app', stage: 'build', urgency: 1, what: 'build it', sub: `${plural(sessions, 'Claude session')} started from the chat`, action: act('Watch', 'watch') }
  return { ...base, who: 'you', stage: 'build', urgency: 1, what: 'go on with the task', sub: 'Claude stopped before the end', action: act('Go on', 'continue', { step: 'task-run' }) }
}

// Approved, and the app prepares the machine for the run that builds.
const startingOf = (item: WorkFacts): Candidate | null => (item.buildStarting ? { who: 'app', stage: 'build', urgency: 0, what: 'build', sub: `on ${item.machineName}`, at: item.updatedAt, action: act('Watch', 'watch') } : null)

export const workCandidate = (item: WorkFacts, waitingReviews = 0, hasPrs = false, machines: Readonly<Record<string, string>> = {}, now: number = Date.now()): Candidate | null => {
  const active = runningOf(item) ?? startingOf(item) ?? failedOf(item)
  if (active) return active
  if (item.kind === 'ticket') return featureWork(item, waitingReviews)
  if (item.kind === 'idea') return ideaWork(item)
  if (item.kind === 'task') return taskWork(item, hasPrs, machines, now)
  return null
}

// Builds saved before 26 Dec 2026 still say it in the old words.
const NO_ROOM = /room for (?:a new session|another Claude)/i
export const MAX_AUTO_STARTS = 5
// The lead's run ends before its sessions open, so a slice is only taken for lost a while after.
const OPEN_GRACE_MS = 10 * 60_000

type Live = WorkItem & { running?: boolean; sessionsOpening?: readonly string[] }

const sessionName = (item: WorkItem, id: string) => `${(item.ticket ?? 'work').toLowerCase()}-${id.toLowerCase()}`
const lastSessionOf = (item: WorkItem, id: string) => item.sessions?.findLast((session) => session.name.endsWith(`-${id.toLowerCase()}`))
const canTry = (item: WorkItem, id: string) => (item.launch?.autoStarts?.[id] ?? 0) < MAX_AUTO_STARTS
const hasPr = (item: WorkItem, id: string) => item.buildMarks?.[id]?.pr != null

export const waitsForRoom = (item: WorkItem, id: string): boolean => item.guided === true && canTry(item, id) && NO_ROOM.test(lastSessionOf(item, id)?.error ?? '')

// Counted as started, yet no session was ever opened for it: nothing builds it.
export const neverOpened = (item: Live, id: string, now: number = Date.now()): boolean =>
  item.launch?.mode === 'herdr' &&
  item.launch.started.includes(id) &&
  !hasPr(item, id) &&
  lastSessionOf(item, id) === undefined &&
  !waitsUnder(item.waiting, id) &&
  !item.running &&
  !(item.sessionsOpening ?? []).includes(sessionName(item, id)) &&
  now - Date.parse(item.launch.at) > OPEN_GRACE_MS

export const reopens = (item: Live, id: string, now: number = Date.now()): boolean => item.guided === true && canTry(item, id) && neverOpened(item, id, now)

// Slices without a pull request whose session is open, opening or waiting for room: they hold a slot.
export const buildingSlices = (item: Live): string[] =>
  (item.launch?.started ?? []).filter((id) => {
    if (hasPr(item, id) || item.buildMarks?.[id]?.state === 'blocked') return false
    if ((item.sessionsOpening ?? []).includes(sessionName(item, id)) || waitsUnder(item.waiting, id)) return true
    const session = lastSessionOf(item, id)
    return session !== undefined && !session.error
  })

export const freeSlots = (item: Live, atOnce: AtOnce, room: number): number => (atOnce === 'fit' ? room : Math.max(0, atOnce - buildingSlices(item).length))

// What the app may start by itself: slices whose parents are pushed, those that found no machine with room, and those no session was opened for.
export const startableSlices = (item: Live, now: number = Date.now()): string[] => {
  if (!item.guided || item.archived || item.launch?.mode !== 'herdr' || planBlock(item) !== null) return []
  const started = item.launch.started
  return item.slices
    .filter((slice) => !hasPr(item, slice.id) && !waitsUnder(item.waiting, slice.id) && canTry(item, slice.id) && (started.includes(slice.id) ? waitsForRoom(item, slice.id) || neverOpened(item, slice.id, now) : slice.dependsOn.every((id) => hasPr(item, id))))
    .map((slice) => slice.id)
}
