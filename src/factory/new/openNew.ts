import type { NewKind } from './newWork'

export interface AskedNew {
  kind: NewKind | true
  // What you started from: a ticket, such as a row of your tickets, or words that are written already.
  with?: { ticket?: string; text?: string; track?: boolean }
}

let asked: AskedNew | null = null
const listeners = new Set<() => void>()

const set = (next: typeof asked) => {
  asked = next
  listeners.forEach((listener) => listener())
}

export const openNew = (kind: NewKind | true = true, values?: AskedNew['with']) => set({ kind, with: values })
export const closeNew = () => set(null)
export const askedNew = () => asked
export const subscribeToNew = (listener: () => void) => {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}
