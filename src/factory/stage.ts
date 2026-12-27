import { firstSentence } from '../lib/firstSentence'
import type { HubPr, PrStatus } from '../hub/hub'
import { type Rollout } from '../hub/automation'
import type { PreviewFact } from '../hub/autoPreview'
import { prId } from './ids'
import type { Candidate, ChildStage, ItemAction, ItemTone, NextMove, RowFilter, Stage, TrackStep, Who } from './itemTypes'
import { STAGE_LABEL, STAGES } from './itemTypes'

export interface QueueFact {
  state: 'queued' | 'merged' | 'stopped'
  needsYou: boolean
  note: string
  mergedAt?: string | null
}

export interface PrFacts {
  queue: QueueFact | null
  rollout: Pick<Rollout, 'state' | 'note'> | null
  // The last check on demo that covers this PR, and when it finished.
  check: { state: 'queued' | 'running' | 'done' | 'failed'; passed: boolean | null } | null
  checkedAt: string | null
  // Verify of this merged PR was skipped: by you, or because the check of the whole feature is Off.
  skipped?: boolean
  // What the test on its preview says, before you review it.
  preview?: PreviewFact | null
}

export const CHECK_WITHIN_MS = 48 * 60 * 60 * 1000

export const prHref = (pr: Pick<HubPr, 'repo' | 'number'>) => `?pr=${encodeURIComponent(`${pr.repo}#${pr.number}`)}`

const SHIP: ReadonlySet<PrStatus> = new Set(['approved', 'queued'])

export const isChecked = (facts: PrFacts, mergedAt: string | null): boolean => {
  if (facts.check?.state === 'done' && facts.check.passed === true) return true
  return facts.checkedAt !== null && mergedAt !== null && Date.parse(facts.checkedAt) >= Date.parse(mergedAt)
}

export const stageOfPr = (pr: Pick<HubPr, 'state' | 'status' | 'mergedAt'>, facts: PrFacts, now: number): ChildStage => {
  if (pr.state === 'closed') return 'done'
  if (pr.state === 'merged') {
    if (isChecked(facts, pr.mergedAt) || facts.skipped === true) return 'done'
    if (facts.rollout || facts.check) return 'verify'
    return pr.mergedAt !== null && now - Date.parse(pr.mergedAt) < CHECK_WITHIN_MS ? 'verify' : 'done'
  }
  return SHIP.has(pr.status) || facts.queue?.state === 'queued' || facts.queue?.state === 'stopped' ? 'ship' : 'review'
}

export interface PrView {
  who: Who
  urgency: 0 | 1 | 2
  tone: ItemTone
  statusText: string
  detail: string
  filter: RowFilter
  // After "Next: you,": a verb that ends before the PR's name.
  verb: string
  action: ItemAction | null
}

const open = (pr: Pick<HubPr, 'repo' | 'number'>, label: string): ItemAction => ({ label, do: 'open', href: prHref(pr) })

const mergedView = (pr: HubPr, facts: PrFacts, stage: ChildStage): PrView => {
  const base = { filter: 'merged' as const, action: null, statusText: 'Merged' }
  if (stage === 'done') return { ...base, who: 'nobody', urgency: 2, tone: 'done', detail: isChecked(facts, pr.mergedAt) ? 'merged · checked on demo' : facts.skipped ? 'merged · test on demo skipped' : 'merged', verb: '' }
  if (facts.check?.state === 'queued' || facts.check?.state === 'running') return { ...base, who: 'app', urgency: 2, tone: 'moving', statusText: 'Checking', detail: 'merged · check on demo running', verb: 'check on demo of' }
  if (facts.check && facts.check.passed !== true) return { ...base, who: 'you', urgency: 0, tone: 'stopped', statusText: 'Check failed', detail: 'merged · the check on demo did not pass', verb: 'look at the failed check on demo of' }
  if (facts.rollout?.state === 'blocked' || facts.rollout?.state === 'gave-up') return { ...base, who: 'you', urgency: 1, tone: 'stopped', statusText: 'Not on demo', detail: `merged · ${facts.rollout.note}`, verb: 'look at the rollout of' }
  if (facts.rollout?.state === 'waiting') return { ...base, who: 'app', urgency: 2, tone: 'moving', statusText: 'Verify', detail: 'merged · on its way to demo', verb: 'check on demo after the rollout of' }
  return { ...base, who: 'nobody', urgency: 2, tone: 'done', statusText: 'Verify', detail: facts.rollout ? 'merged · on demo · check on demo pending' : 'merged · check on demo pending', verb: '' }
}

export const previewWords = (fact: PreviewFact | null | undefined): string => (fact?.state === 'passed' ? `works on its preview, ${fact.note}` : fact?.state === 'untested' ? `not tested on its preview: ${fact.note}` : '')

export const viewOfPr = (pr: HubPr, facts: PrFacts, stage: ChildStage): PrView => {
  if (pr.state === 'merged') return mergedView(pr, facts, stage)
  if (pr.state === 'closed') return { who: 'nobody', urgency: 2, tone: 'waiting', statusText: 'Closed', detail: 'closed without merging', filter: 'merged', verb: '', action: null }
  if (facts.queue?.state === 'stopped') return { who: 'you', urgency: 0, tone: 'stopped', statusText: 'Merge stopped', detail: facts.queue.note, filter: 'you', verb: 'resolve the merge of', action: open(pr, 'Resolve') }
  if (facts.queue?.state === 'queued' || pr.status === 'queued') return { who: 'app', urgency: 2, tone: 'moving', statusText: 'Merging', detail: facts.queue?.note || 'in the merge queue', filter: 'merging', verb: 'merge', action: null }
  const behind = pr.behindParent || pr.onMergedParent === true
  const status = ((): PrView => {
    switch (pr.status) {
      case 'asks':
        return { who: 'you', urgency: 0, tone: 'you', statusText: 'Question', detail: pr.detail, filter: 'you', verb: 'answer Claude on', action: open(pr, 'Answer') }
      case 'claude':
        return /replies to read/.test(pr.detail)
          ? { who: 'you', urgency: 0, tone: 'you', statusText: 'Replies to read', detail: pr.detail, filter: 'you', verb: 'read replies on', action: open(pr, 'Read replies') }
          : { who: 'app', urgency: 2, tone: 'moving', statusText: 'With Claude', detail: pr.detail || 'Claude is working', filter: 'claude', verb: "finish Claude's turn on", action: null }
      case 'changed':
        return { who: 'you', urgency: 0, tone: 'you', statusText: 'Changed since approval', detail: pr.detail, filter: 'you', verb: 'review what changed in', action: open(pr, 'Review changes') }
      case 'ordering':
        return { who: 'app', urgency: 2, tone: 'moving', statusText: 'Claude prepares the review', detail: 'Claude prepares the review', filter: 'claude', verb: 'prepare the review of', action: null }
      case 'approved':
        return { who: 'you', urgency: 1, tone: 'you', statusText: 'Approved', detail: 'approved, not in the merge queue', filter: 'you', verb: 'merge', action: open(pr, 'Merge when ready') }
      case 'review':
        return { who: 'you', urgency: 2, tone: 'you', statusText: 'In review', detail: pr.detail, filter: 'you', verb: 'finish the review of', action: open(pr, 'Continue') }
      case 'ready':
        if (facts.preview?.state === 'running') return { who: 'app', urgency: 2, tone: 'moving', statusText: 'Testing first', detail: facts.preview.note, filter: 'claude', verb: 'test the preview of', action: null }
        if (facts.preview?.state === 'bugs') return { who: 'you', urgency: 1, tone: 'stopped', statusText: `Not ready: ${facts.preview.note}`, detail: `not ready to review · the test on its preview found ${facts.preview.note}`, filter: 'you', verb: 'look at the preview test of', action: { ...open(pr, 'See the bugs'), href: `${prHref(pr)}&tab=preview` } }
        return { who: 'you', urgency: 2, tone: 'you', statusText: 'Ready to review', detail: ['ready to review', previewWords(facts.preview)].filter(Boolean).join(' · '), filter: 'you', verb: 'review', action: open(pr, 'Start review') }
      default:
        return { who: 'nobody', urgency: 2, tone: 'waiting', statusText: 'Waiting', detail: pr.parent === null ? 'waiting' : `waits for #${pr.parent}`, filter: 'waiting', verb: '', action: pr.draft ? null : open(pr, 'Start review') }
    }
  })()
  if (!behind) return status
  const reason = pr.behindParent ? 'needs an update' : 'the one before it is merged'
  return { ...status, tone: 'stopped', detail: status.detail ? `${reason} · ${status.detail}` : reason }
}

const WHO_ORDER: Record<Who, number> = { you: 0, app: 1, others: 2, nobody: 3 }
const stageIndex = (stage: ChildStage) => (stage === 'done' ? STAGES.length : STAGES.indexOf(stage))
const ageOf = (at: string | null | undefined) => (at ? Date.parse(at) : Number.MAX_SAFE_INTEGER)

export const mostBlocking = (left: Candidate, right: Candidate): number =>
  WHO_ORDER[left.who] - WHO_ORDER[right.who] ||
  left.urgency - right.urgency ||
  stageIndex(left.stage) - stageIndex(right.stage) ||
  (right.blocks ?? 0) - (left.blocks ?? 0) ||
  (left.position ?? 0) - (right.position ?? 0) ||
  ageOf(left.at) - ageOf(right.at)

export const earliestStage = (stages: readonly ChildStage[]): ChildStage => stages.reduce<ChildStage>((first, stage) => (stageIndex(stage) < stageIndex(first) ? stage : first), 'done')

// A stage the item went past without doing it reads as skipped, with why.
export const trackOf = (current: ChildStage, skipped: Partial<Record<Stage, string>> = {}): TrackStep[] =>
  STAGES.map((stage, index) => {
    const at = stageIndex(current)
    const note = skipped[stage]
    if (index < at && note !== undefined) return { stage, label: STAGE_LABEL[stage], state: 'skipped', note }
    return { stage, label: STAGE_LABEL[stage], state: index < at ? 'passed' : index === at ? 'current' : 'todo' }
  })

const toneOf = (who: Who): ItemTone => (who === 'you' ? 'you' : who === 'app' ? 'moving' : 'waiting')

const leadOf = (candidate: Candidate) =>
  candidate.who === 'you' ? `Next: you, ${candidate.what}` : candidate.who === 'app' ? `Next by itself: ${candidate.what}` : candidate.who === 'others' ? candidate.person ? `Next: ${candidate.person}, ${candidate.what}` : `Waiting: ${candidate.what}` : candidate.what

export const nextOf = (candidates: readonly Candidate[], extra: readonly string[] = []): NextMove => {
  const [first, ...rest] = [...candidates].sort(mostBlocking)
  if (!first) return { who: 'nobody', tone: 'waiting', text: 'Idle: nobody is moving it', sub: extra.join(' · '), action: null, more: [] }
  const others = rest.filter((candidate) => candidate.who === 'you').length
  const sub = [firstSentence(first.sub ?? ''), others > 0 ? `+${others} more for you` : '', ...extra].filter(Boolean).join(' · ')
  const blocks = first.blocks ?? 0
  return { who: first.who, tone: first.tone ?? toneOf(first.who), text: `${leadOf(first)}${blocks > 0 ? ` · blocks ${blocks}` : ''}`, sub, action: first.action ?? null, more: first.more ?? [] }
}

export const pullId = (pr: Pick<HubPr, 'repo' | 'number'>) => prId(pr.repo, pr.number)
