const DRIFT_PX = 8
const USER_SCROLLS = ['wheel', 'touchmove', 'keydown', 'mousedown'] as const

interface Options {
  offset: () => number
  recenter: () => void
  now: () => number
  frame: (run: () => void) => void
  listen: (type: string, run: () => void) => void
  unlisten: (type: string, run: () => void) => void
  forMs: number
}

export const keepInView = ({ offset, recenter, now, frame, listen, unlisten, forMs }: Options): (() => void) => {
  const until = now() + forMs
  let stopped = false
  const stop = () => {
    if (stopped) return
    stopped = true
    USER_SCROLLS.forEach((type) => unlisten(type, stop))
  }
  USER_SCROLLS.forEach((type) => listen(type, stop))
  const check = () => {
    if (stopped) return
    if (now() > until) return stop()
    if (Math.abs(offset()) > DRIFT_PX) recenter()
    frame(check)
  }
  frame(check)
  return stop
}

export const keepRowInView = (row: HTMLElement, forMs = 2000): (() => void) => {
  const target = () => window.innerHeight / 2 - row.getBoundingClientRect().height / 2
  return keepInView({
    offset: () => row.getBoundingClientRect().top - target(),
    recenter: () => row.scrollIntoView({ block: 'center' }),
    now: () => performance.now(),
    frame: (run) => void window.requestAnimationFrame(run),
    listen: (type, run) => window.addEventListener(type, run, { passive: true, capture: true }),
    unlisten: (type, run) => window.removeEventListener(type, run, { capture: true }),
    forMs,
  })
}
