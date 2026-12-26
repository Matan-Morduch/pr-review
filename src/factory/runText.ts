import { readableAnswer } from '../hub/jobs'

export const STOPPED_BY_YOU = 'Stopped by you.'
export const STOPPED_BEFORE_START = 'Stopped before Claude could start.'
export const isStoppedByYou = (result: string | null): boolean => result === STOPPED_BY_YOU || result === STOPPED_BEFORE_START
// The app restarted, or the machine did and the run could not go on by itself. The session is still there in both.
const STOPPED_BY_RESTART = /^The app server stopped while Claude was working|The machine restarted (?:while|\d+ times while) Claude was working|^Claude did not start on the machine: the app was probably restarted/

const RUN_NAME: Record<string, string> = {
  order: 'Preparing the review',
  review: 'Your review',
  chat: 'Your message',
  explain: 'Explaining a change',
  evidence: 'Reading what the tests show',
  ask: 'Answering a question',
  reply: 'Answering a question',
  fields: 'Listing the fields of a type',
  restack: 'Updating the stack',
  'pre-review-fix': 'Fixing what Claude’s first check found',
}

const kindOf = (kind: string) => kind.split(':')[0]
export const runName = (kind: string): string => RUN_NAME[kindOf(kind)] ?? kind

// Answers on a line or a thread: they show in place, so they are never the state of the PR.
const IN_PLACE = new Set(['explain', 'evidence', 'ask', 'reply', 'fields', 'btw'])
export const answersInPlace = (kind: string): boolean => IN_PLACE.has(kindOf(kind))

export type RunEnd = 'ok' | 'stopped-by-you' | 'stopped-by-restart' | 'failed'
export const runEnd = (status: string, result: string | null): RunEnd =>
  status !== 'error' ? 'ok' : result === STOPPED_BY_YOU ? 'stopped-by-you' : STOPPED_BY_RESTART.test(result ?? '') ? 'stopped-by-restart' : 'failed'

// Lines Claude writes for the app, not for you.
const forTheApp = /^\s*\[(session|slice:[^\]]+|step:[^\]]+|title)\].*$\n?/gm
export const readable = (text: string) => text.replace(forTheApp, '').trim() || text

// The answer of a job ends with the data the app reads; a person reads the words before it.
export const spokenAnswer = (text: string): string => readableAnswer(readable(text)).trim() || 'The answer is a list for the app. Its page shows what came out.'
