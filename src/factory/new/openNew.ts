import type { NewKind } from './newWork'

let asked: NewKind | true | null = null
const listeners = new Set<() => void>()

const set = (next: typeof asked) => {
  asked = next
  listeners.forEach((listener) => listener())
}

export const openNew = (kind: NewKind | true = true) => set(kind)
export const closeNew = () => set(null)
export const askedNew = () => asked
export const subscribeToNew = (listener: () => void) => {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}
