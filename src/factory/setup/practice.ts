// The practice review: made up, kept only in this browser. Nothing here asks a server.
export const LINES = ['func (h *ReturnHandler) Handle(w Writer, r *Request) {', '  invoice, err := h.invoices.Get(r.ID)', '  if err != nil {', '    return err', '  }', '  h.returns.Save(invoice)', '}']
export const FIRST_LINE = 12
export const ASKED_LINE = 17
const QUESTION = 'What happens if Save fails?'
export const SUGGESTED = 'Return the error from Save.'

export interface Practice {
  text: string
  asked: string | null
  requests: string[]
  isViewed: boolean
  isSent: boolean
}

export const START: Practice = { text: QUESTION, asked: null, requests: [], isViewed: false, isSent: false }

export type Move = { do: 'type'; text: string } | { do: 'ask' } | { do: 'request' } | { do: 'suggested' } | { do: 'view' } | { do: 'send' }

const withRequest = (state: Practice, request: string): Practice => (state.requests.includes(request) ? state : { ...state, requests: [...state.requests, request] })

export const played = (state: Practice, move: Move): Practice => {
  if (state.isSent) return state
  const text = state.text.trim()
  switch (move.do) {
    case 'type':
      return { ...state, text: move.text }
    case 'ask':
      return text ? { ...state, asked: text, text: '' } : state
    case 'request':
      return text ? { ...withRequest(state, text), text: state.asked === null ? QUESTION : '' } : state
    case 'suggested':
      return withRequest(state, SUGGESTED)
    case 'view':
      return state.asked === null ? state : { ...state, isViewed: true }
    case 'send':
      return state.isViewed ? { ...withRequest(state, state.requests[0] ?? SUGGESTED), isSent: true } : state
  }
}

export const tasksOf = (state: Practice): { name: string; done: boolean }[] => [
  { name: 'Ask about a line', done: state.asked !== null },
  { name: 'Mark the step viewed', done: state.isViewed },
  { name: 'Send the review', done: state.isSent },
]

export const readPractice = (stored: unknown): Practice => {
  const given = (typeof stored === 'object' && stored !== null ? stored : null) as Partial<Practice> | null
  if (!given || typeof given.text !== 'string') return START
  return { text: given.text, asked: typeof given.asked === 'string' ? given.asked : null, requests: Array.isArray(given.requests) ? given.requests.filter((one) => typeof one === 'string') : [], isViewed: given.isViewed === true, isSent: given.isSent === true }
}
