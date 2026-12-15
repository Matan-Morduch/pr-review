let asked: string | null = null
const listeners = new Set<() => void>()

const set = (next: string | null) => {
  asked = next
  listeners.forEach((listener) => listener())
}

export const openRun = (id: string) => set(id)
export const closeRun = () => set(null)
export const askedRun = () => asked
export const subscribeToRun = (listener: () => void) => {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}

export const runOfHref = (href: string): string | null => {
  if (!href.startsWith('?')) return null
  const params = new URLSearchParams(href)
  const agent = params.get('agent')
  if (agent) return `job:${agent}`
  return params.get('at') === 'activity' ? params.get('run') : null
}
