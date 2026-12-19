import { isStoppedByYou } from '../factory/runText'
import { splitRequests } from './requests'
import { ASK_KIND, type ChatMessage, REPLY_KIND, type ReviewState, type Suggestion } from './types'

export const ABOUT = /^(ask|reply):\d{1,20}$/
// A question to the session itself, on no line and no comment: the transcript shows its answer.
export const ASK_SESSION = `${ASK_KIND}0`

const idOf = (about: string) => Number(about.slice(about.indexOf(':') + 1))

const changeMessages = (state: ReviewState, about: string, change: (messages: ChatMessage[]) => ChatMessage[]): ReviewState => {
  const id = idOf(about)
  if (about.startsWith(REPLY_KIND)) return { ...state, commentChats: { ...state.commentChats, [String(id)]: change(state.commentChats?.[String(id)] ?? []) } }
  return { ...state, questions: state.questions.map((thread) => (thread.id === id ? { ...thread, messages: change(thread.messages) } : thread)) }
}

// Claude only suggests a change here. It becomes a request when you press Add to review, never by itself.
export const withAnswer = (state: ReviewState, about: string, answer: { text: string; failed: boolean; at: string; side?: boolean }): ReviewState => {
  if (about === ASK_SESSION) return state
  if (answer.failed && isStoppedByYou(answer.text)) return changeMessages(state, about, markLastStopped)
  const { text, requests } = answer.failed ? { text: `Could not answer: ${answer.text.slice(0, 300)}`, requests: [] } : splitRequests(answer.text)
  const message: ChatMessage = { role: 'claude', text, at: answer.at, ...(answer.side ? { side: true } : {}), ...(requests.length > 0 ? { suggests: requests.map((request) => ({ text: request })) } : {}) }
  return changeMessages(state, about, (messages) => [...messages, message])
}

export const withSuggestionAdded = (state: ReviewState, about: string, at: string, text: string): ReviewState =>
  changeMessages(state, about, (messages) =>
    messages.map((message) => (message.at === at && message.suggests ? { ...message, suggests: message.suggests.map((entry): Suggestion => (entry.text === text ? { ...entry, added: true } : entry)) } : message)),
  )

const markLastStopped = (messages: ChatMessage[]): ChatMessage[] => {
  const last = messages.findLastIndex((message) => message.role === 'me')
  return messages.map((message, position) => (position === last ? { ...message, stopped: true } : message))
}

// Your messages after Claude's last answer: nothing answered them, so they may be taken back.
export const unanswered = (messages: readonly ChatMessage[]): Set<number> => {
  const answered = messages.findLastIndex((message) => message.role === 'claude')
  return new Set(messages.flatMap((message, position) => (position > answered && message.role === 'me' ? [position] : [])))
}

export const withoutUnanswered = (state: ReviewState, about: string, at: string): ReviewState => {
  const messages = about.startsWith(REPLY_KIND) ? (state.commentChats?.[String(idOf(about))] ?? []) : (state.questions.find((thread) => thread.id === idOf(about))?.messages ?? [])
  const position = messages.findIndex((message) => message.at === at && message.role === 'me')
  if (position === -1 || !unanswered(messages).has(position)) return state
  const next = changeMessages(state, about, (all) => all.filter((_, at) => at !== position))
  return about.startsWith(REPLY_KIND) ? next : { ...next, questions: next.questions.filter((thread) => thread.messages.length > 0) }
}
