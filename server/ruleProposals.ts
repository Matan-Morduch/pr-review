import { randomUUID } from 'node:crypto'
import { readdir } from 'node:fs/promises'
import path from 'node:path'
import { currentRun, type OnFinish, startRun } from './claude.ts'
import { events } from './events.ts'
import { hostOfPr } from './machines.ts'
import { DATA_DIR, HttpError, readJson, writeJson } from './store.ts'
import { registerTimer } from './timers.ts'
import { hostLabel, repoRoot } from './vm.ts'
import type { RuleProposalFact } from '../src/factory/inboxTypes.ts'
import { parseRuleAnswer, reconcileRules, repeatedRequests, type Request, rulePrompt, type RuleProposal, ruleRepo } from '../src/factory/review/repeatRequests.ts'
import { isFromFirstCheck } from '../src/factory/review/preReview.ts'
import { parsePrRef } from '../src/lib/prRef.ts'
import type { ReviewState } from '../src/review/types.ts'

const FILE = path.join(DATA_DIR, 'rule-proposals.json')
const EVERY_MS = 15 * 60_000
const LOOK_BACK_MS = 30 * 24 * 60 * 60_000
const REVIEW_FILE = /^(.+?)__(.+)__(\d+)\.review\.json$/

const read = async (): Promise<RuleProposal[]> => ((await readJson(FILE)) as { rules?: RuleProposal[] } | null)?.rules ?? []
let writing: Promise<unknown> = Promise.resolve()
const change = (apply: (rules: RuleProposal[]) => RuleProposal[]): Promise<RuleProposal[]> => {
  const next = writing.then(async () => {
    const before = await read()
    const after = apply(before)
    if (after !== before) await writeJson(FILE, { rules: after })
    return after
  })
  writing = next.catch(() => undefined)
  return next
}
const changeRule = (id: string, over: Partial<RuleProposal>) => change((rules) => rules.map((rule) => (rule.id === id ? { ...rule, ...over } : rule)))

const requestsSince = async (since: number): Promise<Request[]> => {
  const found: Request[] = []
  for (const name of await readdir(DATA_DIR).catch(() => [] as string[])) {
    const file = REVIEW_FILE.exec(name)
    if (!file) continue
    const state = (await readJson(path.join(DATA_DIR, name)).catch(() => null)) as Partial<ReviewState> | null
    for (const cycle of state?.cycles ?? []) {
      if (!cycle.sentAt || Date.parse(cycle.sentAt) < since) continue
      // A follow-up continues one thread, so it is no new wish.
      for (const comment of cycle.comments ?? []) if (comment.replyTo === undefined && !isFromFirstCheck(comment.lineLabel)) found.push({ pr: `${file[1]}/${file[2]}#${file[3]}`.toLowerCase(), cycle: cycle.number, text: comment.text, at: comment.createdAt })
    }
  }
  return found
}

const look = async (): Promise<void> => {
  const found = repeatedRequests(await requestsSince(Date.now() - LOOK_BACK_MS))
  await change((rules) => reconcileRules(rules, found, new Date().toISOString(), () => randomUUID()))
}
registerTimer({ name: 'rule-proposals', label: 'Requests you make again and again', everyMs: EVERY_MS, safety: 'harmless', run: look })

const keyOf = (id: string) => `rule:${id}`
const act = (id: string, answer: 'yes' | 'no') => ({ method: 'POST' as const, path: '/api/rule-proposals', body: { id, answer } })

export const ruleProposalFacts = async (): Promise<RuleProposalFact[]> =>
  (await read())
    .filter((rule) => rule.state === 'open')
    .map((rule) => ({
      id: rule.id, wish: rule.wish, times: rule.times, prs: rule.prs.map((pr) => Number(pr.split('#')[1])), at: rule.at,
      yes: { label: 'Make it a rule', kind: 'request', request: act(rule.id, 'yes') },
      no: { label: 'Not now', kind: 'request', request: act(rule.id, 'no') },
    }))

export interface RuleFollowUp {
  type: 'rule-pr'
  id: string
}
export const isRuleFollowUp = (value: unknown): value is RuleFollowUp => {
  const given = value as Partial<RuleFollowUp> | null
  return typeof given === 'object' && given !== null && given.type === 'rule-pr' && typeof given.id === 'string'
}

const finish = async (id: string, status: 'done' | 'error', result: string): Promise<void> => {
  const rule = (await read()).find((candidate) => candidate.id === id)
  if (!rule || rule.state !== 'working') return
  const answer = status === 'done' ? parseRuleAnswer(result) : null
  if (!answer) {
    await changeRule(id, { state: 'open', note: 'The last try did not finish' })
    return events.note({ type: 'rule.failed', by: 'app', text: `The rule "${rule.wish}" could not be written: ${result.split('\n')[0].slice(0, 200) || 'no answer'}. It is back on Work` })
  }
  await changeRule(id, { state: 'made', note: answer.summary, ...(answer.prUrl ? { prUrl: answer.prUrl } : {}) })
  events.note({ type: 'rule.made', by: 'app', text: answer.prUrl ? `A pull request for the rule "${rule.wish}" waits for your review` : `No new rule for "${rule.wish}": ${answer.summary}`, ...(answer.prUrl ? { url: answer.prUrl, where: 'github' as const } : {}), data: { rule: id } })
}

export const afterRule =
  ({ id }: RuleFollowUp): OnFinish =>
  (status, result) =>
    void finish(id, status, result).catch((error: unknown) => console.error('[pr-review] a rule could not be kept', error))

const answerRule = async (body: Record<string, unknown>) => {
  const rule = (await read()).find((candidate) => candidate.id === body.id)
  if (!rule || (body.answer !== 'yes' && body.answer !== 'no')) throw new HttpError(404, 'That proposal is not there any more')
  if (rule.state !== 'open') return { state: rule.state }
  if (body.answer === 'no') {
    await changeRule(rule.id, { state: 'dismissed' })
    events.note({ type: 'rule.dismissed', text: `You said no to the rule "${rule.wish}"`, data: { rule: rule.id } })
    return { state: 'dismissed' }
  }
  // Marked first, so a second click never starts a second run.
  let taken = false
  await change((rules) => {
    taken = rules.some((candidate) => candidate.id === rule.id && candidate.state === 'open')
    return taken ? rules.map((candidate) => (candidate.id === rule.id ? { ...candidate, state: 'working' as const } : candidate)) : rules
  })
  if (!taken) return { state: 'working' }
  try {
    const repo = ruleRepo(rule)
    const ref = parsePrRef(rule.prs.find((pr) => pr.startsWith(`${repo}#`)) ?? '', '')
    if (!ref || currentRun(keyOf(rule.id))?.status === 'running') throw new HttpError(409, 'Claude writes this rule already')
    const host = hostOfPr(ref)
    const { root } = await repoRoot(repo, host)
    if (!root) throw new HttpError(502, `There is no folder with ${repo} on ${hostLabel(host)}`)
    const followUp: RuleFollowUp = { type: 'rule-pr', id: rule.id }
    startRun(keyOf(rule.id), { kind: 'rule-pr', prompt: rulePrompt(rule, repo), path: root, sessionId: randomUUID(), resume: false, host }, afterRule(followUp), followUp)
  } catch (error) {
    await changeRule(rule.id, { state: 'open' })
    throw error instanceof HttpError ? error : new HttpError(502, error instanceof Error ? error.message : String(error))
  }
  events.note({ type: 'rule.accepted', text: `You made a rule of "${rule.wish}": Claude opens a small pull request`, data: { rule: rule.id } })
  return { state: 'working' }
}

export const ruleProposalsRoute = async (method: string, url: URL, body: () => Promise<Record<string, unknown>>): Promise<unknown> => {
  if (url.pathname === '/rule-proposals' && method === 'GET') return { rules: await read() }
  if (url.pathname === '/rule-proposals' && method === 'POST') return answerRule(await body())
  throw new HttpError(404, 'Unknown rule route')
}
