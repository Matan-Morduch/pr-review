import { createContext, useContext } from 'react'

// What a thread on a line or a comment may do with an answer Claude still owes: stop it, or take back a message nothing answered.
export interface ThreadActions {
  stop: (about: string) => void
  remove: (about: string, at: string) => void
}

const ThreadActionsContext = createContext<ThreadActions | null>(null)

export const ThreadActionsProvider = ThreadActionsContext.Provider

export const useThreadActions = (): ThreadActions | null => useContext(ThreadActionsContext)
