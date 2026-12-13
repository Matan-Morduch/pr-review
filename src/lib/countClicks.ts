const SEND_EVERY_MS = 20_000
const COUNTED = 'button, a[href], input[type="checkbox"], input[type="radio"], summary, [role="button"], [role="tab"]'

export interface ClickCounter {
  add: (pr: string) => void
  flush: () => void
}

export const createClickCounter = (send: (pr: string, count: number) => void): ClickCounter => {
  const waiting = new Map<string, number>()
  return {
    add: (pr) => void waiting.set(pr, (waiting.get(pr) ?? 0) + 1),
    flush: () => {
      for (const [pr, count] of waiting) send(pr, count)
      waiting.clear()
    },
  }
}

export const prOfAddress = (search: string, defaultRepo = 'anchor-g/mono'): string | null => {
  const pr = new URLSearchParams(search).get('pr')
  if (!pr) return null
  if (/^\d+$/.test(pr)) return `${defaultRepo}#${pr}`
  return /^[\w.-]+\/[\w.-]+#\d+$/.test(pr) ? pr.toLowerCase() : null
}

const post = (pr: string, count: number) =>
  void fetch('/api/events/clicks', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ pr, count }), keepalive: true }).catch(() => undefined)

export const installClickCount = (target: Document) => {
  const counter = createClickCounter(post)
  target.addEventListener(
    'click',
    (event) => {
      const pr = prOfAddress(window.location.search)
      if (pr && event.isTrusted && event.target instanceof Element && event.target.closest(COUNTED)) counter.add(pr)
    },
    true,
  )
  target.addEventListener('visibilitychange', () => target.visibilityState === 'hidden' && counter.flush())
  window.setInterval(counter.flush, SEND_EVERY_MS)
}
