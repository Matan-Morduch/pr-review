import type { JobKind } from '../hub/jobs'
import type { StepName } from '../work/work'

// Titles as they were until 26 Dec 2026. Conversations saved before then start with them,
// and a row you cleared or snoozed is remembered by them: with new words in its mark it would come back.
export const JOB_TITLE_THEN: Partial<Record<JobKind, string>> = {
  devtest: 'Dev test',
  investigate: 'Investigate a bug',
  handover: 'Hand a frontend bug to the fullstack developer',
  verify: 'Dev test a fix on demo',
  improvements: 'Collect improvement requests from Slack',
  'e2e-run': 'Feature E2E: plan, write and run in CI',
  'e2e-ship': 'Feature E2E: finish up',
  'preview-test': 'Dev test on the preview',
  'preview-video': 'Videos of a preview test',
  'preview-fix': 'Fix a preview bug in its PR',
}

// The words of a line a row is remembered by, turned back to what they were.
const WORDS_THEN: readonly [RegExp, string][] = [
  [/\bround (?=\d)/g, 'cycle '],
  [/\b(\d+) part(s?) planned\b/g, '$1 slice$2 planned'],
  [/ needs the newest /g, ' is behind '],
]

export const wordsThen = (line: string): string => WORDS_THEN.reduce((text, [now, then]) => text.replace(now, then), line)

export const STEP_LABEL_THEN: Partial<Record<StepName, string>> = {
  design: 'Read the design canvas',
  understand: 'Read the ticket, the design and the threads',
  plan: 'Write the plan, with its audits',
  split: 'Write the tasks and split them into slices',
  launch: 'Start the slices',
  investigate: 'Investigate and assess',
  reply: 'Send the reply in the thread',
  close: 'Close the investigation',
}
