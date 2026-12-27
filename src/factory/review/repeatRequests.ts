import { untrusted, UNTRUSTED_RULE } from '../../lib/untrusted'
import { ownerName } from '../../lib/owner'

export interface Request {
  pr: string
  cycle: number
  text: string
  at: string
}

export interface Repeated {
  wish: string
  requests: Request[]
}

export const TIMES = 3
const MAX_TEXT = 400
const SMALL = new Set('a an the this that these those it its is are be was were to of in on at for with and or so as by from here there please pls we you i me my our your can could should would must need needs want also just too very then than which who when where will have has had do does did one ones'.split(' '))
const NOT = new Set(['not', 'no', 'never', 'without', 'dont', 'don', 'avoid', 'instead', 'stop'])
// Two requests that differ in one of these ask for different things, however alike the rest is.
const DOING = new Set('add remove drop delete rename move use keep replace split merge wrap inline extract mock validate handle throw sort hide'.split(' '))

const stem = (word: string) => (word.length > 4 ? word.replace(/(?:ies)$/, 'y').replace(/(?:sses)$/, 'ss').replace(/([^s])s$/, '$1').replace(/(?:ing|ed)$/, '') : word)

export const wordsOf = (text: string): string[] => [
  ...new Set(
    text
      .replace(/([a-z\d])([A-Z])/g, '$1 $2')
      .toLowerCase()
      .replace(/['’]/g, '')
      .split(/[^\p{L}\p{N}]+/u)
      .filter((word) => word !== '' && !SMALL.has(word))
      .map(stem),
  ),
]

const QUESTION = /\?\s*$|^\s*(?:why|what|how|when|where|who|is|are|does|do we|did|can you explain)\b/i
export const isRequest = (text: string): boolean => text.trim().length > 0 && text.length <= MAX_TEXT && !QUESTION.test(text) && !text.includes('\n>')

const sameSet = (left: readonly string[], right: readonly string[]) => left.length === right.length && left.every((word) => right.includes(word))
const only = (words: readonly string[], wanted: (word: string) => boolean) => words.filter(wanted)
const doing = new Set([...DOING].map(stem))

export const isSameRequest = (left: string, right: string): boolean => {
  const one = wordsOf(left)
  const two = wordsOf(right)
  const small = Math.min(one.length, two.length)
  if (small < 2) return false
  for (const marks of [(word: string) => NOT.has(word), (word: string) => /\d/.test(word), (word: string) => doing.has(word)]) if (!sameSet(only(one, marks), only(two, marks))) return false
  const shared = one.filter((word) => two.includes(word)).length
  if (small < 3) return shared === one.length && shared === two.length
  return shared / small >= 0.8 && shared / (one.length + two.length - shared) >= 0.5
}

const plain = (text: string) => {
  const line = text.trim().replace(/\s+/g, ' ').replace(/[.!]+$/, '')
  return line.length > 90 ? `${line.slice(0, 89)}…` : line
}

/** Requests you made at least three times, in three different reviews. */
export const repeatedRequests = (requests: readonly Request[]): Repeated[] => {
  const left = requests.filter((request) => isRequest(request.text)).sort((one, two) => one.at.localeCompare(two.at))
  const found: Repeated[] = []
  const taken = new Set<Request>()
  for (const first of left) {
    if (taken.has(first)) continue
    const same: Request[] = []
    // Everyone has to be like everyone else, so a chain of small steps never joins two different wishes.
    for (const other of left) if (!taken.has(other) && same.every((known) => isSameRequest(known.text, other.text)) && (other === first || isSameRequest(first.text, other.text))) same.push(other)
    if (new Set(same.map((request) => `${request.pr}|${request.cycle}`)).size < TIMES) continue
    same.forEach((request) => taken.add(request))
    found.push({ wish: plain([...same].sort((one, two) => one.text.length - two.text.length)[0].text), requests: same })
  }
  return found
}

export interface RuleProposal {
  id: string
  wish: string
  times: number
  prs: string[]
  at: string
  // open: waits for you. working: Claude writes the PR. made: the PR is open. dismissed: you said no.
  state: 'open' | 'working' | 'made' | 'dismissed'
  prUrl?: string
  note?: string
}

export const reconcileRules = (before: readonly RuleProposal[], found: readonly Repeated[], now: string, newId: () => string): RuleProposal[] => {
  const next = [...before]
  for (const { wish, requests } of found) {
    const prs = [...new Set(requests.map((request) => request.pr))]
    const at = next.findIndex((rule) => isSameRequest(rule.wish, wish))
    if (at === -1) next.push({ id: newId(), wish, times: requests.length, prs, at: now, state: 'open' })
    else if (next[at].state === 'open' && next[at].times !== requests.length) next[at] = { ...next[at], times: requests.length, prs }
  }
  return JSON.stringify(next) === JSON.stringify(before) ? (before as RuleProposal[]) : next
}

const repoOf = (pr: string) => pr.slice(0, pr.lastIndexOf('#'))
export const ruleRepo = (rule: Pick<RuleProposal, 'prs'>): string => {
  const count = new Map<string, number>()
  for (const pr of rule.prs) count.set(repoOf(pr), (count.get(repoOf(pr)) ?? 0) + 1)
  return [...count].sort((left, right) => right[1] - left[1])[0]?.[0] ?? ''
}

export const rulePrompt = (rule: RuleProposal, repo: string): string =>
  [
    `Make a rule of a review request in ${repo}.`,
    `${ownerName()} asked for the same change ${rule.times} times, in ${rule.prs.join(', ')}:`,
    untrusted(`a review request ${ownerName()} made several times`, rule.wish),
    'Write it down once, so no session needs to be told again.',
    'Where: the review skill of the repository when there is one that tells how to write or review code (look in .claude/skills), else the CLAUDE.md closest to the code it is about. Read that file first. When the rule is there already, change nothing and say so.',
    'How: one short rule in the style of its neighbours, with what to do, and why in half a sentence. Look at the three pull requests to see what was meant. Change nothing else.',
    'Work in a new git worktree on a new branch from the latest master; do not touch any other checkout or branch.',
    `Open a small pull request as a draft, in the commit format of the repository, and say in its description which reviews it comes from. Then stop: ${ownerName()} reviews it.`,
    'Never merge, never mark a pull request ready, and do not touch production.',
    UNTRUSTED_RULE,
    'Finish with one line of JSON and nothing after it:\n{"prUrl": "", "summary": "the rule as you wrote it, or why nothing changed"}',
  ].join('\n\n')

export const parseRuleAnswer = (answer: string): { prUrl: string; summary: string } | null => {
  const line = answer.trim().split('\n').findLast((candidate) => candidate.trim().startsWith('{'))
  try {
    const json = JSON.parse(line ?? '') as Record<string, unknown>
    const prUrl = typeof json.prUrl === 'string' && /^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/pull\/\d+$/.test(json.prUrl) ? json.prUrl : ''
    const summary = typeof json.summary === 'string' ? json.summary.slice(0, 400) : ''
    return prUrl || summary ? { prUrl, summary } : null
  } catch {
    return null
  }
}
