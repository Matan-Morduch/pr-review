import { branchPrefix, ownerName } from '../lib/owner'

export type QuestionState = 'open' | 'answered' | 'withdrawn'

export interface QuestionOption {
  key: string
  text: string
}

export interface OpenQuestion {
  id: string
  project: string
  // The ticket the question is about, which may be a sub-ticket of the project.
  ticket: string
  askedBy: 'lead' | 'orchestrator'
  text: string
  options: QuestionOption[]
  recommended: string | null
  askedAt: string
  lastAskedAt: string
  times: number
  // 'chat': read back from the lead's earlier answers, not asked in the structured form.
  found: 'asked' | 'chat'
  state: QuestionState
  answer?: string
  answeredAt?: string
}

export interface QuestionAsk {
  ticket: string
  key: string | null
  text: string
  options: QuestionOption[]
  recommended: string | null
}

export interface QuestionSettled {
  ticket: string
  key: string | null
}

interface ChatMessage {
  role: 'me' | 'claude'
  text: string
  at: string
  failed?: boolean
  fromApp?: boolean
}

const MAX_TEXT = 1000
const MAX_OPTION = 300
const ASK_BLOCK = /<ask-([a-z0-9-]+) ticket="([A-Z][A-Z0-9]*-\d+)"((?:\s+(?:key|recommend)="[^"<>\n]{0,60}")*)\s*>([\s\S]*?)<\/ask-\1>/g
const SETTLED_BLOCK = /<question-settled ticket="([A-Z][A-Z0-9]*-\d+)"((?:\s+key="[^"<>\n]{0,60}")?)\s*>([\s\S]*?)<\/question-settled>/g
const OPTION_LINE = /^\s*(?:[-*]\s*)?\(?([A-Z])\)?[:.)]\s+(.+)$/
const attr = (attrs: string, name: string) => new RegExp(`${name}="([^"]*)"`).exec(attrs)?.[1]?.trim() || null
const slug = (key: string | null) => (key ? key.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || null : null)

export const questionId = (project: string, ticket: string, key: string | null) => `q:${project}:${ticket}${key ? `:${key}` : ''}`.toLowerCase()

const shown = (ask: QuestionAsk) =>
  [`**Question for you about ${ask.ticket}:** ${ask.text}`, ...ask.options.map((option) => `- **${option.key}**: ${option.text}${option.key === ask.recommended ? ' (recommended)' : ''}`)].join('\n')

// The blocks become plain words in the chat; the app keeps the question itself.
export const parseQuestions = (answer: string): { text: string; asks: QuestionAsk[]; settled: QuestionSettled[] } => {
  const asks: QuestionAsk[] = []
  const settled: QuestionSettled[] = []
  const text = answer
    .replace(ASK_BLOCK, (whole, _name: string, ticket: string, attrs: string, body: string) => {
      const lines = body.split('\n')
      const options = lines.flatMap((line) => {
        const option = OPTION_LINE.exec(line)
        return option ? [{ key: option[1], text: option[2].trim().slice(0, MAX_OPTION) }] : []
      })
      const question = lines.filter((line) => !OPTION_LINE.test(line)).join(' ').replace(/\s+/g, ' ').trim().slice(0, MAX_TEXT)
      if (!question) return whole
      const recommend = attr(attrs, 'recommend')
      const ask = { ticket, key: slug(attr(attrs, 'key')), text: question, options, recommended: options.some((option) => option.key === recommend) ? recommend : null }
      asks.push(ask)
      return shown(ask)
    })
    .replace(SETTLED_BLOCK, (_whole, ticket: string, attrs: string, why: string) => {
      settled.push({ ticket, key: slug(attr(attrs, 'key')) })
      return `(The question about ${ticket} no longer needs your answer${why.trim() ? `: ${why.trim()}` : ''})`
    })
  return { text: asks.length + settled.length > 0 ? text.replace(/\n{3,}/g, '\n\n').trim() : answer, asks, settled }
}

export const mergeAsked = (
  stored: readonly OpenQuestion[],
  input: { project: string; askedBy: OpenQuestion['askedBy']; at: string; asks: readonly QuestionAsk[]; settled: readonly QuestionSettled[]; found?: readonly OpenQuestion[] },
): OpenQuestion[] => {
  const byId = new Map(stored.map((question) => [question.id, question]))
  for (const ask of input.asks) {
    const id = questionId(input.project, ask.ticket, ask.key)
    const before = byId.get(id) ?? input.found?.find((question) => question.id === id)
    const fresh = { text: ask.text, options: ask.options, recommended: ask.recommended, lastAskedAt: input.at, askedBy: input.askedBy }
    if (!before) byId.set(id, { id, project: input.project, ticket: ask.ticket, ...fresh, askedAt: input.at, times: 1, found: 'asked', state: 'open' })
    else {
      const { answer: _answer, answeredAt: _answeredAt, ...rest } = before
      byId.set(id, { ...rest, ...fresh, times: before.times + 1, state: 'open' })
    }
  }
  for (const done of input.settled) {
    const id = questionId(input.project, done.ticket, done.key)
    const before = byId.get(id) ?? input.found?.find((question) => question.id === id)
    if (before?.state === 'open') byId.set(id, { ...before, state: 'withdrawn', answeredAt: input.at })
  }
  return [...byId.values()]
}

const ASKING = /([A-Z][A-Z0-9]*-\d+)\**\s+(?:still\s+)?(?:needs|waits on|is waiting on|waits for)\s+your\s+(?:A or B|A-or-B(?: answer)?|answer|decision|call)\b[^:\n]*:\s*([^\n]+)/g
const LETTERS = /^(.*?)\s*\(A\)\s*(?:,\s*)?or\s+(.+?)\s*\(B\)/
const RECOMMEND = /I recommend \**\(?([AB])\b/

const plain = (text: string) => text.replace(/\*+/g, '').replace(/\s+/g, ' ').trim()
const asQuestion = (line: string) => {
  const text = plain(line).replace(/[.\s]+$/, '')
  const upper = text.charAt(0).toUpperCase() + text.slice(1)
  return upper.endsWith('?') ? upper : `${upper}?`
}

const picksLetter = (text: string) => /^\s*(?:[Oo]ption\s+)?\(?[AB]\)?[\s.!]*$/.test(text) || /(?:[Gg]o with|[Pp]ick|[Cc]hoose|[Oo]ption|[Aa]nswer is)\s+\(?[AB]\)?(?!\w)/.test(text)
const namesTicket = (text: string, ticket: string) => new RegExp(`\\b${ticket.split('-')[1]}\\b`).test(text)

interface Sighting {
  at: string
  ticket: string
  text: string
  options: QuestionOption[]
}

const sightingsIn = (message: ChatMessage): Sighting[] =>
  [...message.text.matchAll(ASKING)].flatMap((match) => {
    const line = plain(match[2])
    const letters = LETTERS.exec(line)
    if (!letters) return []
    const first = letters[1].split(/[,:;]\s*/).at(-1)?.trim() ?? ''
    const second = letters[2].trim()
    if (!first || !second) return []
    return [{ at: message.at, ticket: match[1], text: asQuestion(line), options: [{ key: 'A', text: first }, { key: 'B', text: second }] }]
  })

// Read-only and careful: only "TICKET needs your A or B: x (A) or y (B)" that you did not answer after the last time it was asked.
export const questionsInChat = (project: string, messages: readonly ChatMessage[], askedBy: OpenQuestion['askedBy']): OpenQuestion[] => {
  const said = messages.filter((message) => message.role === 'claude' && !message.failed)
  const sightings = said.flatMap(sightingsIn)
  const tickets = [...new Set(sightings.map((sighting) => sighting.ticket))]
  return tickets.flatMap((ticket): OpenQuestion[] => {
    const mine = sightings.filter((sighting) => sighting.ticket === ticket)
    const last = mine[mine.length - 1]
    const answered = messages.some((message) => message.role === 'me' && !message.fromApp && message.at > last.at && (namesTicket(message.text, ticket) || picksLetter(message.text)))
    if (answered) return []
    const advice = said.findLast((message) => message.at <= last.at && message.text.includes(ticket) && RECOMMEND.test(message.text))
    const askedAt = advice && advice.at < mine[0].at ? advice.at : mine[0].at
    return [{ id: questionId(project, ticket, null), project, ticket, askedBy, text: last.text, options: last.options, recommended: advice ? (RECOMMEND.exec(advice.text)?.[1] ?? null) : null, askedAt, lastAskedAt: last.at, times: mine.length, found: 'chat', state: 'open' }]
  })
}

export const openQuestionsOf = (stored: readonly OpenQuestion[], found: readonly OpenQuestion[]): OpenQuestion[] => {
  const ids = new Set(stored.map((question) => question.id))
  return [...stored, ...found.filter((question) => !ids.has(question.id))].sort((left, right) => left.askedAt.localeCompare(right.askedAt))
}

const chosenWords = (question: OpenQuestion, choice: string | null): string => {
  const option = question.options.find((candidate) => candidate.key === choice)
  return option ? `${option.key}, ${option.text}` : ''
}

export const answerText = (question: OpenQuestion, choice: string | null, note: string): string => {
  const chosen = chosenWords(question, choice)
  return `My answer to your question about ${question.ticket} ("${question.text}"): ${[chosen ? `${chosen}.` : '', note.trim()].filter(Boolean).join(' ')}`
}

export const withAnswer = (question: OpenQuestion, choice: string | null, at: string, note = ''): OpenQuestion => ({ ...question, state: 'answered', answer: [chosenWords(question, choice), note.trim()].filter(Boolean).join(' · ') || 'answered', answeredAt: at })

export const withdrawn = (question: OpenQuestion, at: string): OpenQuestion => ({ ...question, state: 'withdrawn', answer: 'Not needed any more (you said so)', answeredAt: at })

export const QUESTION_RULE = () => [
  `When ${ownerName()} has to decide something before a ticket can go on, ask it as a question block, never only in your prose: <ask-${branchPrefix()} ticket="ANCR-123" recommend="A">the question in one sentence`,
  'A: one line, what A means',
  `B: one line, what B means</ask-${branchPrefix()}>`,
  `Use the ticket the decision is about (a sub-ticket when it is about one). recommend and the lettered lines are optional: leave them out for an open question. The app keeps the question on that ticket's page, on the project page and in ${ownerName()}'s Inbox until it is answered, and the answer comes back to you as a message from ${ownerName()}.`,
  'To ask again, or to change the question, send the same block for the same ticket: it updates the open question, it does not add one. For a second question on the same ticket add key="a-short-name" to both blocks. When a question no longer needs an answer, add <question-settled ticket="ANCR-123">one line why</question-settled>.',
].join('\n')

export const openQuestionsText = (questions: readonly OpenQuestion[]): string => {
  const open = questions.filter((question) => question.state === 'open')
  return open.length === 0 ? '' : [`Questions you asked ${ownerName()} that have no answer yet (the app shows them; do not ask them again in prose):`, ...open.map((question) => `- ${question.ticket}: ${question.text}${question.options.length > 0 ? ` (${question.options.map((option) => `${option.key}: ${option.text}`).join('; ')})` : ''}`)].join('\n')
}
