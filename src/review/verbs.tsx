import { createContext, useContext } from 'react'
import type { QuestionThread } from './types'

// What the cards under the code can do with an answer, without passing it through every file of the diff.
export interface Verbs {
  addSuggestion: (about: string, at: string, text: string) => unknown
  addFromQuestion: (thread: QuestionThread, text: string) => unknown
}

const VerbsContext = createContext<Verbs>({ addSuggestion: () => undefined, addFromQuestion: () => undefined })
export const VerbsProvider = VerbsContext.Provider
export const useVerbs = (): Verbs => useContext(VerbsContext)
