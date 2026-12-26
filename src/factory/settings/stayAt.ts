// The parts of a page get their content one after another, so the page is often still short when a link wants one of them on top.
const GIVE_UP_MS = 10_000
const TAKES_OVER = ['wheel', 'touchstart', 'pointerdown', 'keydown'] as const

// Brings the element to the top, and again each time the page grows, until somebody scrolls, taps or types.
export const stayAt = (element: HTMLElement, page: HTMLElement): (() => void) => {
  const bring = () => element.scrollIntoView({ block: 'start' })
  const sizes = new ResizeObserver(bring)
  const stop = () => {
    sizes.disconnect()
    window.clearTimeout(timer)
    for (const type of TAKES_OVER) window.removeEventListener(type, stop, true)
  }
  const timer = window.setTimeout(stop, GIVE_UP_MS)
  for (const type of TAKES_OVER) window.addEventListener(type, stop, { capture: true, passive: true })
  bring()
  sizes.observe(page)
  return stop
}
