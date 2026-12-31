import { type BugTicket, jobsOfBug, MAX_ROLLOUT_TRIES, prNumberOf, type Rollout, rolloutTriesOf, WITH_QA_STATE } from '../hub/automation'
import { inPlainWords } from '../hub/failureWords'
import { type Job, jobSummary, waitsForRollout } from '../hub/jobs'
import { prNumberOfUrl } from '../work/fixProgress'
import { MAX_TRIES } from './autopilot'
import { fixedTargetOf, targetState } from './closeSheet'
import { failedChecksOf } from './autopilotWork'
import { answeringOf, asksAside, runningOf } from './itemWork'
import type { Candidate, ChildStage, ItemAction } from './itemTypes'
import { cardOfBug, type DevtestFinding, prFactsOf, type WorkFacts, type World } from './itemWorld'
import { openedPlace, stateOfPr } from './outsidePrs'
import { personName } from './handOver'
import { prHref, type PrView, stageOfPr, viewOfPr } from './stage'

export interface Finding {
  area: 'backend' | 'frontend' | 'unclear'
  sure: boolean
  summary: string
  example: string
  at: string | null
  // When Claude is not sure: what fits the evidence, and the check it would do next.
  causes?: { cause: string; evidence: string }[]
  next?: string
}

const text = (value: unknown) => (typeof value === 'string' ? value : '')
const act = (label: string, name: ItemAction['do'], data?: Record<string, string>): ItemAction => ({ label, do: name, ...(data ? { data } : {}) })

const causesOf = (value: unknown): NonNullable<Finding['causes']> =>
  (Array.isArray(value) ? value : []).flatMap((entry) => {
    const { cause, evidence } = (typeof entry === 'object' && entry !== null ? entry : {}) as Record<string, unknown>
    return text(cause).trim() ? [{ cause: text(cause).trim(), evidence: text(evidence).trim() }] : []
  }).slice(0, 5)

// "Unknown: …" says Claude found no cause, so there is nothing to fix there.
const isKnown = ({ cause }: { cause: string }) => !/^(unknown|unclear|not known|not investigated)\b/i.test(cause)

// A finding that is sure has one cause, and that is its summary.
const unsure = (sure: boolean, all: NonNullable<Finding['causes']>, next: string) => {
  const causes = all.filter(isKnown)
  return sure ? {} : { ...(causes.length > 0 ? { causes } : {}), ...(next.trim() ? { next: next.trim() } : {}) }
}

export const findingOfJob = (job: Job | null): Finding | null =>
  job?.result
    ? { area: job.result.area === 'backend' || job.result.area === 'frontend' ? job.result.area : 'unclear', sure: job.result.sure === true, summary: text(job.result.summary), example: text(job.result.example), at: job.finishedAt, ...unsure(job.result.sure === true, causesOf(job.result.causes), text(job.result.next)) }
    : null

export const closedTicket = (bug: Pick<BugTicket, 'stateType'>) => bug.stateType === 'completed' || bug.stateType === 'canceled'

const DOING: Partial<Record<Job['kind'], [ChildStage, string]>> = {
  investigate: ['understand', 'look for the cause on demo, without changing anything'],
  fix: ['build', 'fix it, with a test first'],
  revert: ['build', 'open a revert PR'],
  handover: ['decide', 'hand it over'],
  verify: ['verify', 'check on demo'],
}

const COUNT: Record<number, string> = { 2: 'Two', 3: 'Three', 4: 'Four', 5: 'Five' }

const choices = (finding: Finding, owner: string | null): Pick<Candidate, 'stage' | 'what' | 'sub' | 'action' | 'more'> => {
  const fix = act('Fix it here', 'fix')
  const over = act('Hand over', 'hand-over')
  const no = act('Not a bug', 'not-a-bug')
  if (!finding.sure || finding.area === 'unclear') return { stage: 'decide', what: 'pick a way forward · Claude is not sure', sub: `${(finding.causes?.length ?? 0) > 1 ? `${COUNT[finding.causes?.length ?? 0] ?? finding.causes?.length} causes fit what Claude found; no` : 'No'} fix is written`, action: act('Look deeper', 'look-into', finding.next ? { note: finding.next } : undefined), more: [] }
  if (finding.area === 'frontend') return { stage: 'decide', what: 'decide', sub: `Frontend${owner ? ` · ${owner} can take it` : ''}`, action: over, more: [fix, no] }
  return { stage: 'build', what: 'open a draft fix PR?', sub: 'Backend · Claude is sure', action: fix, more: [over, no] }
}

const failedCheck = (bug: string, jobs: readonly Job[], pr: string): Candidate => {
  const failed = failedChecksOf(bug, jobs)
  const revert = act(`Revert #${pr}`, 'revert', { pr })
  if (failed >= MAX_TRIES) return { who: 'you', stage: 'verify', urgency: 0, tone: 'stopped', what: `${failed} fixes did not hold`, sub: 'the app stops trying by itself', action: revert, more: [act('Fix again', 'fix-again', { pr })] }
  return { who: 'you', stage: 'verify', urgency: 0, tone: 'stopped', what: `fix again (try ${failed + 1} of ${MAX_TRIES}) or revert #${pr}`, sub: 'The fix is in master and on demo · the app does not hold back the production deploy', action: act('Fix again', 'fix-again', { pr }), more: [revert] }
}

const rolloutCandidate = (rollout: Rollout | null, auto: boolean, pr: number): Candidate => {
  const base = { stage: 'verify' as const, urgency: 1 as const, at: rollout?.mergedAt }
  if (!rollout) return { ...base, who: 'you', what: `check #${pr} on demo`, sub: 'the app is not watching this merge', action: act('Check on demo', 'check', { pr: String(pr) }) }
  if (rollout.state === 'blocked' || rollout.state === 'gave-up') return { ...base, who: 'you', tone: 'stopped', what: `see why #${pr} is not on demo`, sub: rollout.note, action: act('Check again', 'check', { rollout: rollout.id }) }
  if (!auto) return { ...base, who: 'you', what: `check #${pr} on demo`, sub: rollout.state === 'on-demo' ? 'it is on demo' : rollout.note, action: act('Check on demo', 'check', { pr: String(pr) }) }
  return rollout.state === 'on-demo' ? { ...base, who: 'app', what: 'check on demo', sub: 'the fix is on demo', action: act('Check now', 'check', { pr: String(pr) }) } : { ...base, who: 'app', what: 'check on demo after the rollout', sub: rollout.note, action: act('Check now', 'check', { pr: String(pr) }) }
}

// The check moved the ticket itself; a ticket in another state now was moved again by somebody after it.
const movedBackSince = (bug: Pick<BugTicket, 'id' | 'state'>, check: Job): string => {
  const moves = Array.isArray(check.result?.moved) ? check.result.moved : []
  const to = moves.map((move) => (typeof move === 'string' ? new RegExp(`^${bug.id}\\s*->\\s*(.+)$`).exec(move.trim())?.[1]?.trim() : undefined)).findLast(Boolean)
  return to && to !== bug.state ? `it moved ${bug.id} to ${to}, and ${bug.id} is ${bug.state} again since` : ''
}

export interface BugParts {
  stage: ChildStage
  candidate: Candidate | null
  finding: Finding | null
  prs: number[]
  finished: boolean
  answering?: boolean
  // How it was settled, in place of a next step.
  settled?: string
}

// Somebody opened the pull request by hand, or merged one after the run: that is the next thing to look at, not the run.
const hasFixSince = (world: World, card: ReturnType<typeof cardOfBug>, run: Job): boolean => {
  if (card.openPrs.length + card.teamOpen.length + card.teamMerged.length > 0) return true
  const merged = world.projects.flatMap((project) => project.prs).filter((pr) => card.mergedPrs.includes(pr.number))
  return merged.some((pr) => pr.mergedAt !== null && run.finishedAt !== null && Date.parse(pr.mergedAt) > Date.parse(run.finishedAt))
}

const SAID_BY_THE_VERB = new Set(['ready to review', 'Claude prepares the review'])
const nextNoteOf = (view: PrView) => view.detail.split(' · ').filter((part) => !SAID_BY_THE_VERB.has(part)).join(' · ')

export const bugParts = (world: World, bug: BugTicket, project: string): BugParts => {
  const card = cardOfBug(world, bug, project)
  const jobs = world.jobs.filter((job) => job.ticket === project)
  const facts = world.automation[project]
  const auto = facts?.settings.auto === true
  const owner = facts?.settings.fullstack ? personName(facts.settings.fullstack) : null
  const hold = facts?.holds[bug.id] ?? null
  const finding = findingOfJob(card.finding)
  const prs = [...card.openPrs, ...card.mergedPrs]
  const busy = (job: Job) => job.state === 'queued' || job.state === 'running'
  const mine = jobsOfBug(bug.id, jobs)
  // A chat answers you beside the next step; it is no step of the bug.
  const answering = mine.some((job) => job.kind === 'chat' && busy(job))
  const done = (candidate: Candidate | null): BugParts => ({ stage: candidate?.stage ?? 'close', candidate, finding, prs, finished: false, answering })
  if (closedTicket(bug)) return { stage: 'done', candidate: null, finding, prs, finished: true }

  const working = mine.findLast((job) => job.kind !== 'chat' && busy(job)) ?? null
  if (working) {
    const [stage, what] = DOING[working.kind] ?? ['decide', 'work on it']
    return done({ who: 'app', stage, urgency: 0, what, sub: working.state === 'queued' ? 'waiting for its turn' : '', at: working.startedAt ?? working.createdAt, action: act('Watch', 'watch', { job: working.id }) })
  }
  const last = card.last
  if (last?.state === 'failed' && !last.stopped && !last.seen && card.step !== 'review') return done({ who: 'you', stage: DOING[last.kind]?.[0] ?? 'decide', urgency: 0, tone: 'stopped', what: `try again to ${DOING[last.kind]?.[1] ?? 'finish it'}`, sub: jobSummary(last), at: last.finishedAt, action: act('Try again', 'retry', { job: last.id }) })

  if (last?.kind === 'fix' && last.state === 'done' && !last.seen && prNumberOf(last.result?.prUrl) === null && !hasFixSince(world, card, last)) return done({ who: 'you', stage: 'build', urgency: 0, tone: 'stopped', what: 'read what Claude did: it opened no pull request', sub: jobSummary(last), at: last.finishedAt, action: act('Read', 'watch', { job: last.id }), more: [act('Try again', 'retry', { job: last.id })] })

  const openPr = card.openPrs[0]
  if (openPr !== undefined) {
    const pr = world.projects.flatMap((candidate) => candidate.prs).find((candidate) => candidate.number === openPr)
    // Claude just opened it, and GitHub was not read since.
    if (!pr) {
      const place = openedPlace(jobs, project, openPr)
      return done({ who: 'you', stage: 'review', urgency: 1, what: `review #${openPr}`, ...(place ? { action: { label: 'Start review', do: 'open', href: prHref(place) } } : {}) })
    }
    const prFacts = prFactsOf(world, project, pr)
    const stage = stageOfPr(pr, prFacts, world.now)
    const view = viewOfPr(pr, prFacts, stage)
    return done({ who: view.who === 'nobody' ? 'app' : view.who, stage, urgency: view.urgency === 2 ? 1 : view.urgency, what: view.verb ? `${view.verb} #${openPr}` : view.detail, sub: nextNoteOf(view), action: view.action ?? { label: `Open #${openPr}`, do: 'open', href: prHref(pr) } })
  }

  if (card.step === 'demo' || card.step === 'devtest') {
    const pr = Math.max(...card.mergedPrs)
    const check = jobs.findLast((job) => job.kind === 'verify' && job.input.pr === String(pr)) ?? null
    if (check?.state === 'done' && check.result?.fixed === true) return done({ who: 'you', stage: 'close', urgency: 1, what: `close it: move ${bug.id} to ${targetState('fixed', fixedTargetOf(jobs, bug.id))}`, sub: ['Check on demo passed', movedBackSince(bug, check)].filter(Boolean).join(' · '), at: check.finishedAt, action: act('Close…', 'close') })
    if (check?.state === 'done' && check.result?.fixed === false) return done(failedCheck(bug.id, jobs, String(pr)))
    if (check && waitsForRollout(check) && rolloutTriesOf(check) < MAX_ROLLOUT_TRIES) return done({ who: 'app', stage: 'verify', urgency: 1, what: 'check on demo again', sub: 'demo did not have the change yet', action: act('Try now', 'check', { pr: String(pr) }) })
    if (check) return done({ who: 'you', stage: 'verify', urgency: 1, tone: 'stopped', what: 'check on demo again', sub: jobSummary(check), action: act('Check on demo', 'check', { pr: String(pr) }) })
    return done(rolloutCandidate(world.rollouts.findLast((rollout) => rollout.number === pr) ?? null, auto, pr))
  }

  if (card.step === 'others') {
    const handed = jobs.findLast((job) => job.kind === 'handover' && job.subject === bug.id && job.state === 'done')
    const to = text(handed?.input.to) || owner || bug.assignee || 'a teammate'
    if (card.otherPartMerged) return done({ who: 'you', stage: 'verify', urgency: 1, what: 'end the hold: the other part is merged', action: act('End the hold', 'end-hold') })
    if (card.teamMerged.length > 0 && card.teamOpen.length === 0 && !WITH_QA_STATE(bug.state)) return done({ who: 'you', stage: 'close', urgency: 1, what: 'close it', sub: `The fix ${card.teamMerged.map((number) => `#${number}`).join(', ')} is merged`, action: act('Close…', 'close') })
    if (WITH_QA_STATE(bug.state)) return done({ who: 'others', person: 'QA', stage: 'close', urgency: 2, what: `testing ${bug.id}`, sub: `${bug.id} is ${bug.state}`, action: act('Close…', 'close') })
    if (hold) return done({ who: 'others', stage: 'verify', urgency: 2, what: hold, sub: 'this part works on demo', action: act('End the hold', 'end-hold') })
    return done({ who: 'others', person: to.split(' ')[0], stage: 'close', urgency: 2, what: `fixing ${bug.id}`, sub: 'handed over · the app watches the ticket and its PR', action: act('Close…', 'close') })
  }

  if (finding) return done({ who: 'you', urgency: 0, at: finding.at, ...choices(finding, owner) })
  return done(auto ? { who: 'app', stage: 'understand', urgency: 1, what: 'look into it', sub: 'starts within a minute' } : { who: 'you', stage: 'understand', urgency: 2, what: 'let Claude look into it', action: act('Look into it', 'start') })
}

export const findingOfAlert = (item: WorkFacts): Finding | null =>
  item.alert ? { area: item.alert.area ?? 'unclear', sure: item.alert.confidence === 'sure', summary: item.alert.why || item.alert.cause || item.alert.summary, example: '', at: item.step?.finishedAt ?? null, ...unsure(item.alert.confidence === 'sure', item.alert.cause ? [{ cause: item.alert.cause, evidence: (item.alert.evidence ?? []).map((entry) => entry.fact).join(' · ') }] : [], item.alert.notChecked ?? '') } : null

const SUGGESTS: Partial<Record<string, string>> = { fix: 'Claude suggests a fix', ticket: 'Claude suggests a ticket', idea: 'Claude suggests to think it through first' }

// Claude says what it would do with an alert. That comes first, and the other ways stay next to it.
const alertChoices = (finding: Finding, next: string, hasTicket: boolean): Pick<Candidate, 'stage' | 'what' | 'sub' | 'action' | 'more'> => {
  if (!finding.sure) return choices(finding, null)
  const fix = act('Fix it here', 'fix')
  const over = act('Hand over', 'hand-over')
  const no = act('Not a bug', 'not-a-bug')
  const draft = hasTicket ? [] : [act('Draft a ticket', 'draft-ticket')]
  const [action, ...more] = next === 'ticket' ? [...draft, fix, over, no] : next === 'idea' ? [act('Turn into an idea', 'to-idea'), fix, ...draft, over, no] : [fix, ...draft, over, no]
  return { stage: 'decide', what: 'decide', sub: [SUGGESTS[next], finding.area === 'unclear' ? '' : finding.area].filter(Boolean).join(' · '), action, more }
}

// Merged is not fixed: the fix waits for demo, then for the dev test there, and only a passed or skipped dev test lets you close it.
const mergedFix = (world: World, item: WorkFacts, pr: number): Candidate => {
  const ticket = item.fixTicket?.ticket ?? item.fix?.ticket ?? item.ticket ?? ''
  const rollout = world.rollouts.findLast((candidate) => candidate.number === pr) ?? null
  const project = rollout?.ticket ?? ticket
  const check = world.jobs.findLast((job) => job.kind === 'verify' && job.input.pr === String(pr)) ?? null
  const watched = world.automation[project]?.settings.auto === true
  const byItself = watched && (world.checkDemo?.[project] ?? 'self') === 'self'
  const verify = { stage: 'verify' as const, urgency: 1 as const, at: rollout?.mergedAt, more: [act('Skip the test on demo', 'skip-check')] }
  const devtest = (label: string) => act(label, 'check', { pr: String(pr), project, ...(rollout ? { sha: rollout.mergeSha } : {}) })
  const close = (sub: string): Candidate => ({ who: 'you', stage: 'close', urgency: 1, what: 'close it', sub, action: act('Close…', 'close') })
  if (check?.state === 'done' && check.result?.fixed === true) return close(`The test of #${pr} on demo passed`)
  // Keyed by the work file, so the skip holds at whichever address the item opens.
  if (world.marks.skippedChecks?.[`work:${item.id}`]) return close(`You skipped the test of #${pr} on demo`)
  if (check?.state === 'done' && check.result?.fixed === false) return failedCheck(ticket, world.jobs, String(pr))
  if (check?.state === 'queued' || check?.state === 'running') return { ...verify, who: 'app', what: `test #${pr} on demo`, sub: check.state === 'queued' ? 'waiting for its turn' : 'Claude tests it on demo now', action: act('Watch', 'watch', { job: check.id }) }
  if (check && waitsForRollout(check) && rolloutTriesOf(check) < MAX_ROLLOUT_TRIES) return { ...verify, who: 'app', what: `test #${pr} on demo again`, sub: 'demo did not have the change yet', action: devtest('Try now') }
  if (check) return { ...verify, who: 'you', tone: 'stopped', what: `test #${pr} on demo again`, sub: jobSummary(check), action: devtest('Test on demo') }
  if (rollout?.state === 'blocked' || rollout?.state === 'gave-up') return { ...verify, who: 'you', tone: 'stopped', what: `see why #${pr} is not on demo`, sub: rollout.note, action: act('Check again', 'check', { rollout: rollout.id, project }) }
  if (rollout?.state === 'on-demo') return byItself ? { ...verify, who: 'app', what: `test #${pr} on demo`, sub: 'it is on demo · starts by itself', action: devtest('Test now') } : { ...verify, who: 'you', what: `test #${pr} on demo`, sub: watched ? 'it is on demo · Autopilot asks first' : 'it is on demo', action: devtest('Test on demo') }
  if (rollout) return byItself ? { ...verify, who: 'app', what: `wait for #${pr} to reach demo`, sub: rollout.note } : { ...verify, who: 'you', what: `check whether #${pr} is on demo`, sub: rollout.note, action: act('Check again', 'check', { rollout: rollout.id, project }) }
  return byItself ? { ...verify, who: 'app', what: `wait for #${pr} to reach demo`, sub: 'the app starts watching the merge within a few minutes' } : { ...verify, who: 'you', what: `test #${pr} on demo`, sub: 'the app is not watching this merge', action: devtest('Test on demo') }
}

// An alert has no ticket yet, or its ticket is under no project, so only its own file says where it stands.
export const alertParts = (world: World, item: WorkFacts, ticket: { state: string; stateType: string } | null): BugParts => {
  const finding = findingOfAlert(item)
  const pr = prNumberOfUrl(item.fix?.pr)
  const prs = pr === null ? [] : [pr]
  const out = (candidate: Candidate | null): BugParts => ({ stage: candidate?.stage ?? 'close', candidate, finding, prs, finished: false, answering: answeringOf(item) })
  if (item.archived || item.resolvedAt || (ticket && closedTicket(ticket))) return { stage: 'done', candidate: null, finding, prs, finished: true }
  const running = runningOf(item)
  if (running) return out({ ...running, stage: item.step?.name === 'fix' ? 'build' : item.step?.name === 'investigate' ? 'understand' : item.alert ? 'decide' : 'understand' })
  if (item.step?.status === 'error' && !asksAside(item)) return out({ who: 'you', stage: item.alert ? 'decide' : 'understand', urgency: 0, tone: 'stopped', what: 'try again: Claude stopped before the end', sub: inPlainWords(item.step.error?.split('\n')[0] ?? ''), at: item.step.finishedAt, action: act('Try again', 'retry') })
  const handed = world.marks.handed[`work:${item.id}`]
  const known = pr === null ? undefined : world.projects.flatMap((project) => project.prs).find((candidate) => candidate.number === pr)
  const state = pr === null ? null : stateOfPr(world, pr)
  if (known && state !== 'closed') {
    const facts = prFactsOf(world, null, known)
    const stage = stageOfPr(known, facts, world.now)
    const view = viewOfPr(known, facts, stage)
    if (known.state !== 'merged') return out({ who: view.who === 'nobody' ? 'app' : view.who, stage, urgency: 1, what: view.verb ? `${view.verb} #${pr}` : view.detail, sub: nextNoteOf(view), action: view.action ?? { label: `Open #${pr}`, do: 'open', href: prHref(known) } })
  }
  if (pr !== null && state === 'merged') return out(mergedFix(world, item, pr))
  if (pr !== null && state !== 'closed') return out({ who: 'you', stage: 'review', urgency: 1, what: `review #${pr}`, sub: item.fix?.summary ?? '', action: { label: `Open #${pr}`, do: 'open', href: `?pr=${encodeURIComponent((item.fix?.pr ?? '').replace(/^https:\/\/github\.com\/([^/]+\/[^/]+)\/pull\/(\d+).*$/, '$1#$2'))}` } })
  if (handed) {
    const fix = handed.pr?.state === 'merged' ? handed.pr : null
    const closed = handed.ticket && closedTicket(handed.ticket) ? handed.ticket : null
    if (fix || closed) return out({ who: 'you', stage: 'close', urgency: 1, what: 'close it', sub: fix ? `${handed.to}'s fix #${fix.number} is merged` : `${closed?.id} is ${closed?.state}`, action: act('Close…', 'close') })
    const merged = world.projects.flatMap((project) => project.teamPrs).filter((candidate) => candidate.state === 'merged' && item.ticket !== null && candidate.tickets.includes(item.ticket))
    if (merged.length > 0) return out({ who: 'you', stage: 'close', urgency: 1, what: 'close it', sub: `${handed.to}'s fix ${merged.map((candidate) => `#${candidate.number}`).join(', ')} is merged`, action: act('Close…', 'close') })
    return out({ who: 'others', person: handed.to.split(' ')[0], stage: 'close', urgency: 2, what: `fixing ${item.ticket ?? 'it'}`, sub: handed.pr?.state === 'open' ? `#${handed.pr.number} is open · the app watches it` : 'handed over · the app watches the ticket and its PR', at: handed.at, action: act('Close…', 'close') })
  }
  if (!finding) return out({ who: 'you', stage: 'understand', urgency: 1, what: 'let Claude look into it', action: act('Look into it', 'start') })
  // Claude found no cause and had no link to start from: the link is what it needs.
  if (!finding.sure && !finding.causes && item.links.length === 0) return out({ who: 'you', stage: 'understand', urgency: 0, what: 'add the link to the alert', sub: 'Claude could not find the alert without it', at: finding.at, action: act('Add the link', 'context'), more: [act('Look deeper', 'look-into'), act('Not a bug', 'not-a-bug')] })
  if (item.alert?.next === 'nothing' && finding.sure) return out({ who: 'you', stage: 'decide', urgency: 0, what: 'close it: Claude says it is not a bug', sub: item.alert.summary, at: finding.at, action: act('Not a bug', 'not-a-bug'), more: [act('Fix it here', 'fix'), act('Hand over', 'hand-over')] })
  if (item.ticketDraft && !item.ticket) return out({ who: 'you', stage: 'decide', urgency: 1, what: 'read the ticket draft', sub: 'nothing is sent yet', action: act('Open the draft', 'review-draft'), more: [act('Fix it here', 'fix')] })
  return out({ who: 'you', urgency: 0, at: finding.at, ...alertChoices(finding, item.alert?.next ?? '', item.ticket !== null) })
}

const settledParts = (settled: NonNullable<DevtestFinding['settled']>): Pick<BugParts, 'stage' | 'candidate' | 'settled' | 'finished'> => ({
  stage: settled.pr === null ? 'done' : settled.merged ? 'verify' : 'review',
  candidate: null,
  settled: settled.words,
  finished: true,
})

export const findingParts = (found: DevtestFinding): BugParts => ({
  stage: 'decide',
  candidate: { who: 'you', stage: 'decide', urgency: 1, what: 'make a ticket for it', sub: `found by the test on demo · ${found.bug.area}${found.bug.sure ? ' · sure' : ' · not sure'}`, at: found.job.finishedAt, action: act('Create ticket', 'ticket'), more: [act('Not a bug', 'not-a-bug')] },
  finding: { area: found.bug.area, sure: found.bug.sure, summary: found.bug.why || found.bug.summary, example: '', at: found.job.finishedAt },
  prs: found.settled?.pr ? [found.settled.pr] : [],
  finished: false,
  ...(found.settled ? settledParts(found.settled) : {}),
})
