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
  const { text, requests } = answer.failed ? { text: `Could not answer: ${answer.text.slice(0, 300)}`, requests: [] } : splitRequests(answer.text)
  const message: ChatMessage = { role: 'claude', text, at: answer.at, ...(answer.side ? { side: true } : {}), ...(requests.length > 0 ? { suggests: requests.map((request) => ({ text: request })) } : {}) }
  return changeMessages(state, about, (messages) => [...messages, message])
}

export const withSuggestionAdded = (state: ReviewState, about: string, at: string, text: string): ReviewState =>
  changeMessages(state, about, (messages) =>
    messages.map((message) => (message.at === at && message.suggests ? { ...message, suggests: message.suggests.map((entry): Suggestion => (entry.text === text ? { ...entry, added: true } : entry)) } : message)),
  )
