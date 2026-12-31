import type { Rollout, BugTicket } from './automation'
import type { E2eBugView } from './featureE2e'
import { type Job, waitsForRollout } from './jobs'

// A bug the suite found, from the run until its fix is checked on demo. The card is about what is left, not about the day of the run.

export type E2eStage = 'open' | 'fixing' | 'merged' | 'fixed' | 'dropped'

export interface E2eProgress {
  stage: E2eStage
  pill: string
  tone: 'stopped' | 'moving' | 'you' | 'done' | 'waiting'
  /** Where it stands, instead of what went wrong. Empty: nothing is done about it yet. */
  line: string
}

type VerifyJob = Pick<Job, 'kind' | 'subject' | 'state' | 'input' | 'result'> & { stopped?: boolean }
type FixRollout = Pick<Rollout, 'number' | 'state'>

const BROKEN: E2eProgress = { stage: 'open', pill: 'product bug', tone: 'stopped', line: '' }

const afterMerge = (number: number, rollout: FixRollout | undefined, jobs: readonly VerifyJob[]): E2eProgress => {
  const merged = (line: string): E2eProgress => ({ stage: 'merged', pill: 'fix merged', tone: 'moving', line })
  const check = jobs.findLast((job) => job.kind === 'verify' && job.subject === `#${number}` && !job.stopped)
  if (check?.state === 'queued' || check?.state === 'running') return merged('Claude checks the fix on demo now.')
  if (check?.state === 'done' && check.result?.fixed === true) return { stage: 'fixed', pill: 'fixed', tone: 'done', line: 'Checked on demo: the bug is gone.' }
  if (check?.state === 'done' && check.result?.fixed === false && !waitsForRollout(check)) return { stage: 'open', pill: 'still there', tone: 'stopped', line: 'The fix is on demo, but the bug is still there.' }
  if (check && !waitsForRollout(check)) return { ...merged('Claude could not check the fix on demo. Look at the bug.'), tone: 'you' }
  if (rollout?.state === 'on-demo') return merged('The fix is on demo, not checked there yet.')
  if (rollout?.state === 'blocked' || rollout?.state === 'gave-up') return { ...merged('The app could not see whether the fix is on demo. Look at the bug.'), tone: 'you' }
  return merged('Not on demo yet. It is done once the fix is checked there.')
}

export const e2eProgressOf = ({ view, rollouts, jobs, bugs }: { view: E2eBugView; rollouts: readonly FixRollout[]; jobs: readonly VerifyJob[]; bugs: readonly Pick<BugTicket, 'id' | 'stateType'>[] }): E2eProgress => {
  if (view.state === 'dropped') return { stage: 'dropped', pill: 'dropped', tone: 'waiting', line: 'You dropped it.' }
  if (view.state !== 'filed') return BROKEN
  const { fix } = view
  const rollout = 'number' in fix ? rollouts.find((candidate) => candidate.number === fix.number) : undefined
  const checked = 'number' in fix && (fix.state === 'merged' || rollout) ? afterMerge(fix.number, rollout, jobs) : null
  if (checked?.stage === 'fixed') return checked
  const ticket = bugs.find((bug) => bug.id === view.id)
  if (ticket?.stateType === 'completed') return { stage: 'fixed', pill: 'done', tone: 'done', line: `${view.id} is closed in Linear.` }
  if (ticket?.stateType === 'canceled') return { stage: 'dropped', pill: 'cancelled', tone: 'waiting', line: `${view.id} is cancelled in Linear.` }
  if (checked) return checked
  if (fix.state === 'starting' || fix.state === 'fixing') return { stage: 'fixing', pill: 'being fixed', tone: 'moving', line: 'Claude writes the fix and opens a draft PR.' }
  if (fix.state === 'pr') return { stage: 'fixing', pill: 'fix is ready', tone: 'you', line: 'The fix waits for your review.' }
  return BROKEN
}

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`

/** "15 passed · 1 fix waits for demo": a count that is zero is not said, except when there is nothing else. */
export const e2eHeadline = (run: { passed: number; productBugs: number; flaky: number }, stages: readonly E2eStage[]): string => {
  const count = (stage: E2eStage) => stages.filter((one) => one === stage).length
  // The answer may count more bugs than it lists: those are open too.
  const open = Math.max(count('open'), run.productBugs - (stages.length - count('open')))
  const merged = count('merged')
  return [
    `${run.passed} passed`,
    open > 0 && plural(open, 'product bug'),
    count('fixing') > 0 && `${plural(count('fixing'), 'bug')} being fixed`,
    merged > 0 && `${merged === 1 ? '1 fix' : `${merged} fixes`} to check on demo`,
    count('fixed') > 0 && `${plural(count('fixed'), 'bug')} fixed`,
    stages.length === 0 && open === 0 && 'no product bug',
    run.flaky > 0 && `${run.flaky} sometimes failed`,
  ]
    .filter(Boolean)
    .join(' · ')
}

// Claude names the tickets "[E2E] …"; on this card every bug is one.
export const withoutE2eTag = (title: string): string => title.replace(/^\[E2E\]\s*/i, '')

const isDecided = ({ view, progress }: { view: E2eBugView; progress: E2eProgress }): boolean =>
  progress.stage === 'open' ? view.state === 'filed' && view.fix.state === 'none' : !(progress.stage === 'merged' && progress.tone === 'you')

// Finished tests that ask nothing of you: the card may be one line. `asks` are questions and marks in the product code Claude needs; Stop here settles those, never a bug.
export const e2eSettled = ({ run, bugs, asks, stopped }: { run: { productBugs: number; ciUrl: string }; bugs: readonly { view: E2eBugView; progress: E2eProgress }[]; asks: number; stopped: boolean }): boolean =>
  run.ciUrl !== '' && run.productBugs <= bugs.length && bugs.every(isDecided) && (asks === 0 || stopped)
