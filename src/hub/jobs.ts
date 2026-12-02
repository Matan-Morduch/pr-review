import type { ProjectSettings } from './automation'

export type JobKind = 'devtest' | 'investigate' | 'handover' | 'fix' | 'verify' | 'ticket' | 'ask' | 'replies' | 'spec-sync' | 'improvements' | 'done-report'

export type JobState = 'queued' | 'running' | 'done' | 'failed'

export interface Job {
  id: string
  ticket: string
  kind: JobKind
  subject: string
  input: Record<string, string>
  state: JobState
  by: 'you' | 'app'
  createdAt: string
  startedAt: string | null
  finishedAt: string | null
  result: Record<string, unknown> | null
  answer: string | null
  seen: boolean
}

export interface JobRequest {
  kind: JobKind
  subject: string
  input: Record<string, string>
}

export const JOB_TITLE: Record<JobKind, string> = {
  devtest: 'Dev test the project',
  investigate: 'Investigate a bug',
  handover: 'Hand a frontend bug to the fullstack developer',
  fix: 'Fix a backend bug',
  verify: 'Check a fix on demo',
  ticket: 'Create a bug ticket',
  ask: 'Send questions to Slack',
  replies: 'Read the replies in Slack',
  'spec-sync': 'Compare the spec with Slack',
  improvements: 'Collect improvement requests from Slack',
  'done-report': 'Report what is still open',
}

const STRONG_MODEL = 'claude-fable-5-2'
const STRONG_FALLBACK = 'claude-opus-5-5'
const LIGHT_MODEL = 'claude-sonnet-5-5'
const HEAVY: JobKind[] = ['devtest', 'investigate', 'fix', 'verify', 'spec-sync']

export const modelsOf = (kind: JobKind): { model: string; fallbackModel?: string } => (HEAVY.includes(kind) ? { model: STRONG_MODEL, fallbackModel: STRONG_FALLBACK } : { model: LIGHT_MODEL })

const ENDING = (shape: string) => `Finish with one line of JSON and nothing after it:\n${shape}`
const LIMITS = 'Never merge a pull request, never mark one ready for review, never force-push a branch you did not create, and never change anything in production.'

type PromptOf = (ticket: string, input: Record<string, string>, settings: ProjectSettings) => string

const PROMPTS: Record<JobKind, PromptOf> = {
  devtest: (ticket) =>
    [
      `Dev test project ${ticket} with the dev-test skill, from start to finish, without stopping for approval: Matan waives the plan review and reads the plan afterwards.`,
      'Plan: read the whole spec of the ticket and its sub-tickets, then write the plan as a list of user actions, as detailed as you can, covering every edge case the spec and the code imply. Put the plan in a pull request in the playwright-e2e repo so Matan can read it, and merge that pull request yourself once the tests are written (this one merge is allowed).',
      'Then write the tests, run them, and study every failure: reproduce it by hand before calling it a product bug.',
      'For each product bug decide whether it is a backend bug (Go services) or a frontend bug, and whether you are sure it is a real bug. Collect every question that only product can answer.',
      'Do not create Linear tickets, do not open fix pull requests and do not write in Slack; the app does that from your answer.',
      LIMITS.replace('Never merge a pull request, never', 'Apart from the plan pull request, never merge a pull request, never'),
      ENDING('{"planUrl": "", "runUrl": "", "passed": 0, "failed": 0, "bugs": [{"title": "", "area": "backend" | "frontend", "sure": true | false, "detail": "steps, expected, actual, evidence"}], "questions": ["one question for product per entry"]}'),
    ].join('\n\n'),
  investigate: (ticket, input) =>
    [
      `Investigate bug ticket ${input.bug} of project ${ticket} with the investigate skill. Read the ticket with its comments and attachments, reproduce on demo when you can, and find the cause in the code.`,
      'Decide where the fix belongs: "backend" (Go services) or "frontend" (frontend packages and TypeScript services). Say "unclear" when you cannot tell.',
      'Change nothing: no code, no ticket, no message.',
      ENDING('{"area": "backend" | "frontend" | "unclear", "sure": true | false, "summary": "cause and the place in the code, two or three sentences"}'),
    ].join('\n\n'),
  handover: (ticket, input, settings) =>
    [
      `Bug ticket ${input.bug} of project ${ticket} is a frontend bug. Hand it to ${settings.fullstack ?? 'the fullstack developer'}.`,
      `1. In Linear, assign ${input.bug} to ${settings.fullstack ?? 'that person'} and add a comment with this finding: ${input.summary ?? 'see the ticket'}`,
      `2. Send ${settings.fullstack ?? 'that person'} one short direct message in Slack with the ticket link and the finding. Write it as Matan would, plain and friendly.`,
      'If you cannot find exactly one matching person in Linear or Slack, do neither and say so.',
      ENDING('{"done": true | false, "detail": "what you did, or why not"}'),
    ].join('\n\n'),
  fix: (ticket, input) =>
    [
      `Fix backend bug ${input.bug} of project ${ticket}.${input.context ? ` Context: ${input.context}` : ''}`,
      'Work in a new git worktree on a new branch from the latest master; do not touch any other checkout or branch. Follow the repository rules: a failing test first, then the fix, all tests of the area green.',
      `Open the pull request as a draft, with ${input.bug} in the title in the repository's commit format, and link it to the Linear ticket. Then stop: Matan reviews it.`,
      LIMITS,
      ENDING('{"prUrl": "", "branch": "", "summary": "what was wrong and what you changed", "tested": "what you ran"}'),
    ].join('\n\n'),
  verify: (ticket, input) =>
    [
      `The fix for ${input.bugs} (pull request #${input.pr}) of project ${ticket} is on demo. Check on demo that the bug is gone: follow the steps of the ticket with the browser tools, and check one neighbouring case that could have broken.`,
      'Then, in Linear, for each of those tickets: when the bug is gone, move it to "Ready for QA" if someone else created it, or to "Done" if Matan created it, and add a comment saying it was checked on demo and how. When the bug is still there, leave the state as it is and add a comment with what you saw.',
      ENDING('{"fixed": true | false, "detail": "what you did and saw", "moved": ["ANCR-1 -> Ready for QA"]}'),
    ].join('\n\n'),
  ticket: (ticket, input) =>
    [
      `Create one Linear bug ticket as a sub-ticket of ${ticket}, with the label "bug", assigned to Matan.`,
      `Title: ${input.title}`,
      `Description: ${input.detail}`,
      `First search the sub-tickets of ${ticket} for the same bug; when one exists, create nothing and return it.`,
      ENDING('{"id": "ANCR-1", "url": "", "existed": true | false}'),
    ].join('\n\n'),
  ask: (ticket, input, settings) =>
    [
      `Post these questions for product in the Slack channel ${settings.slackChannel ?? '(no channel set: stop and say so)'} of project ${ticket}. One message per question, each starting a thread, written as Matan would: short, with the context needed to answer without opening anything.`,
      input.questions,
      ENDING('{"sent": [{"question": "", "link": ""}]}'),
    ].join('\n\n'),
  replies: (ticket, input, settings) =>
    [
      `Read the replies to these Slack threads in ${settings.slackChannel ?? 'the project channel'} of project ${ticket}. Write nothing in Slack.`,
      input.threads,
      'For each thread say whether it has an answer, a question back to Matan, or nothing yet.',
      ENDING('{"threads": [{"link": "", "status": "answered" | "question" | "nothing", "text": "the answer or the question, in one or two sentences"}]}'),
    ].join('\n\n'),
  'spec-sync': (ticket, _input, settings) =>
    [
      `Compare the spec of project ${ticket} (the Linear ticket, its sub-tickets and the documents they link) with what was agreed in the Slack channel ${settings.slackChannel ?? '(no channel set: stop and say so)'} since the spec was last changed.`,
      'List only real differences: something agreed in Slack that the spec does not say, or says differently. Change nothing and write nothing in Slack.',
      'When there are differences, draft one message for the channel that lists them and asks which is right.',
      ENDING('{"matches": true | false, "differences": ["one per entry, with the Slack link"], "draft": "the message for the channel, or empty"}'),
    ].join('\n\n'),
  improvements: (ticket, _input, settings) =>
    [
      `Read the Slack channel ${settings.slackChannel ?? '(no channel set: stop and say so)'} of project ${ticket} and collect improvement requests and ideas that are not bugs. Write nothing in Slack.`,
      'For each: what is asked, the link to the message, and whether someone asked to implement it, it was declined, or it is still undecided.',
      ENDING('{"items": [{"text": "", "link": "", "status": "asked" | "declined" | "undecided"}]}'),
    ].join('\n\n'),
  'done-report': (ticket, _input, settings) =>
    [
      `Project ${ticket} is done or close to it. List what is still open: bug sub-tickets that are not Done or Canceled, and improvement requests in the Slack channel ${settings.slackChannel ?? '(none set)'} that were neither done nor declined. Change nothing and write nothing in Slack.`,
      ENDING('{"ticketState": "", "openBugs": [{"id": "", "title": "", "state": ""}], "openRequests": [{"text": "", "link": ""}]}'),
    ].join('\n\n'),
}

export const jobPrompt = (job: Pick<Job, 'ticket' | 'kind' | 'input'>, settings: ProjectSettings): string => PROMPTS[job.kind](job.ticket, job.input, settings)

export const parseJobResult = (answer: string): Record<string, unknown> | null => {
  const end = answer.lastIndexOf('}')
  for (let start = answer.lastIndexOf('{', end); start >= 0; start = answer.lastIndexOf('{', start - 1)) {
    try {
      const parsed: unknown = JSON.parse(answer.slice(start, end + 1))
      if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) return parsed as Record<string, unknown>
    } catch {
      if (start === 0) break
    }
  }
  return null
}

const list = (value: unknown): Record<string, unknown>[] => (Array.isArray(value) ? value.filter((entry): entry is Record<string, unknown> => typeof entry === 'object' && entry !== null) : [])
const text = (value: unknown): string => (typeof value === 'string' ? value : '')

export const jobSummary = (job: Job): string => {
  const result = job.result
  if (job.state === 'queued') return 'waiting for its turn'
  if (job.state === 'running') return 'working…'
  if (job.state === 'failed') return `failed: ${(job.answer ?? '').slice(0, 160) || 'no answer'}`
  if (!result) return 'finished, but the answer could not be read; open it'
  switch (job.kind) {
    case 'devtest': {
      const bugs = list(result.bugs)
      const backend = bugs.filter((bug) => bug.area === 'backend').length
      return `${Number(result.passed) || 0} passed, ${Number(result.failed) || 0} failed · ${bugs.length} bug${bugs.length === 1 ? '' : 's'} (${backend} backend, ${bugs.length - backend} frontend) · ${Array.isArray(result.questions) ? result.questions.length : 0} questions for product`
    }
    case 'investigate':
      return `${text(result.area) || 'unclear'}${result.sure === true ? '' : ', not sure'}: ${text(result.summary)}`
    case 'handover':
      return `${result.done === true ? 'handed over' : 'not handed over'}: ${text(result.detail)}`
    case 'fix':
      return `${text(result.prUrl) || 'no pull request'} · ${text(result.summary)}`
    case 'verify':
      return `${result.fixed === true ? 'fixed on demo' : 'NOT fixed on demo'}: ${text(result.detail)}`
    case 'ticket':
      return `${text(result.id)}${result.existed === true ? ' (existed already)' : ' created'}`
    case 'ask':
      return `${list(result.sent).length} question${list(result.sent).length === 1 ? '' : 's'} posted`
    case 'replies': {
      const threads = list(result.threads)
      return `${threads.filter((thread) => thread.status === 'answered').length} answered, ${threads.filter((thread) => thread.status === 'question').length} with a question for you, ${threads.filter((thread) => thread.status === 'nothing').length} without a reply`
    }
    case 'spec-sync':
      return result.matches === true ? 'the spec matches the channel' : `${Array.isArray(result.differences) ? result.differences.length : 0} difference${Array.isArray(result.differences) && result.differences.length === 1 ? '' : 's'} between the spec and the channel`
    case 'improvements':
      return `${list(result.items).length} request${list(result.items).length === 1 ? '' : 's'}, ${list(result.items).filter((item) => item.status === 'asked').length} asked to implement`
    case 'done-report':
      return `${list(result.openBugs).length} open bug${list(result.openBugs).length === 1 ? '' : 's'}, ${list(result.openRequests).length} open request${list(result.openRequests).length === 1 ? '' : 's'}`
  }
}

export const needsYou = (job: Job): boolean => {
  if (job.seen || job.state === 'queued' || job.state === 'running') return false
  if (job.state === 'failed' || !job.result) return true
  const result = job.result
  if (job.kind === 'devtest' || job.kind === 'fix' || job.kind === 'done-report') return true
  if (job.kind === 'verify') return result.fixed !== true
  if (job.kind === 'handover') return result.done !== true
  if (job.kind === 'investigate') return result.area === 'unclear' || result.sure !== true
  if (job.kind === 'replies') return list(result.threads).some((thread) => thread.status === 'question')
  if (job.kind === 'spec-sync') return result.matches !== true
  if (job.kind === 'improvements') return list(result.items).some((item) => item.status === 'asked')
  return false
}

export const followUps = (job: Job, settings: ProjectSettings): JobRequest[] => {
  if (!settings.auto || job.state !== 'done' || !job.result) return []
  const result = job.result
  if (job.kind === 'investigate' && result.sure === true) {
    if (result.area === 'frontend' && settings.fullstack) return [{ kind: 'handover', subject: job.subject, input: { bug: job.subject, summary: text(result.summary) } }]
    if (result.area === 'backend') return [{ kind: 'fix', subject: job.subject, input: { bug: job.subject, context: text(result.summary) } }]
  }
  if (job.kind === 'devtest') {
    const tickets = list(result.bugs)
      .filter((bug) => bug.sure === true && text(bug.title))
      .map((bug): JobRequest => ({ kind: 'ticket', subject: text(bug.title).slice(0, 80), input: { title: text(bug.title), detail: text(bug.detail), area: text(bug.area) } }))
    const questions = Array.isArray(result.questions) ? result.questions.filter((question): question is string => typeof question === 'string' && question.trim() !== '') : []
    const ask: JobRequest[] = questions.length > 0 && settings.slackChannel ? [{ kind: 'ask', subject: `${questions.length} questions`, input: { questions: questions.map((question, position) => `${position + 1}. ${question}`).join('\n') } }] : []
    return [...tickets, ...ask]
  }
  if (job.kind === 'ticket' && job.input.area === 'backend' && text(result.id)) return [{ kind: 'fix', subject: text(result.id), input: { bug: text(result.id), context: job.input.detail ?? '' } }]
  if (job.kind === 'verify' && result.fixed === false) return [{ kind: 'fix', subject: job.subject, input: { bug: job.input.bugs ?? job.subject, context: `The fix in pull request #${job.input.pr} did not solve it on demo: ${text(result.detail)}` } }]
  return []
}

export const laterSteps = (job: Job): JobRequest[] => {
  if (job.kind !== 'ask' || job.state !== 'done' || !job.result) return []
  const threads = list(job.result.sent).filter((sent) => text(sent.link))
  if (threads.length === 0) return []
  return [{ kind: 'replies', subject: job.subject, input: { threads: threads.map((sent) => `- ${text(sent.question)} ${text(sent.link)}`).join('\n') } }]
}

const HOUR = 60 * 60 * 1000

export const dueAtHours = (hours: number[], lastRunAt: string | null, now: Date): boolean => {
  const slots = hours.map((hour) => new Date(now.getFullYear(), now.getMonth(), now.getDate(), hour).getTime()).filter((slot) => slot <= now.getTime())
  const latest = Math.max(...slots, -Infinity)
  return Number.isFinite(latest) && now.getTime() - latest < 6 * HOUR && (lastRunAt === null || Date.parse(lastRunAt) < latest)
}

export const DAILY: { kind: JobKind; hours: number[]; needsChannel: boolean }[] = [
  { kind: 'spec-sync', hours: [10, 18], needsChannel: true },
  { kind: 'improvements', hours: [11], needsChannel: true },
]
