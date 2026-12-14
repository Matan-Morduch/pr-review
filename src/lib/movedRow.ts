// A list can change while the mouse is on its way: the press then lands on the row that slid in, and may send or approve the wrong thing.
export const SETTLE_MS = 600

interface Spot {
  x: number
  y: number
  row: string | null
}

export const createMovedRow = (clock: () => number = Date.now) => {
  let last: Spot | null = null
  let movedAt = -Infinity
  return {
    // Another row in the same spot, without the mouse or the page having moved.
    at: (spot: Spot): void => {
      if (last && last.x === spot.x && last.y === spot.y && last.row !== null && spot.row !== null && last.row !== spot.row) movedAt = clock()
      // You moved the mouse yourself, so you see what is under it.
      else if (last && (last.x !== spot.x || last.y !== spot.y)) movedAt = -Infinity
      last = spot
    },
    scrolled: (): void => void (last = null),
    isFresh: (): boolean => clock() - movedAt < SETTLE_MS,
  }
}

const rowOf = (target: EventTarget | null) => (target instanceof Element ? (target.closest('[data-row]')?.getAttribute('data-row') ?? null) : null)

export const installMovedRowGuard = (target: Document, say: () => void): void => {
  const moved = createMovedRow()
  const look = (event: PointerEvent) => event.pointerType === 'mouse' && moved.at({ x: event.clientX, y: event.clientY, row: rowOf(event.target) })
  for (const name of ['pointermove', 'pointerover', 'pointerdown'] as const) target.addEventListener(name, look, true)
  target.addEventListener('scroll', moved.scrolled, true)
  target.addEventListener(
    'click',
    (event) => {
      // The keyboard clicks with detail 0, and it acts on what has the focus.
      if (event.detail === 0 || !moved.isFresh() || rowOf(event.target) === null || !(event.target as Element).closest('button, a')) return
      event.preventDefault()
      event.stopImmediatePropagation()
      say()
    },
    true,
  )
}
