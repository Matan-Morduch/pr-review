import type { NewDraft, NewKind } from './newWork'

export interface AskedNew {
  kind: NewKind | true
  with?: Partial<NewDraft>
}

let asked: AskedNew | null = null
const listeners = new Set<() => void>()

const set = (next: typeof asked) => {
  asked = next
  listeners.forEach((listener) => listener())
}

export const openNew = (kind: NewKind | true = true, values?: Partial<NewDraft>) => set({ kind, with: values })
export const closeNew = () => set(null)
export const askedNew = () => asked
export const subscribeToNew = (listener: () => void) => {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}
