export interface Box {
  left: number
  top: number
  right: number
  bottom: number
}

export interface Surroundings {
  // What you can see: smaller than the page while the keyboard of a phone is open.
  view: Box
  // The list at the left side, when there is one.
  side: Box | null
  // Boxes with text and their buttons; the one you type in is the first when `typing` is true.
  avoid: readonly Box[]
  typing: boolean
  // Lower edge of the bar on top, and upper edge of what is fixed at the bottom.
  head: number
  foot: number
  // A sheet of a phone has its buttons at the bottom.
  topFirst: boolean
}

export const NARROW = 800
const MARGIN = 8
const PHONE_MARGIN = 16
const WIDEST = 360
const NARROWEST = 220

export const isNarrow = (view: Box): boolean => view.right - view.left <= NARROW

export const boxesMeet = (a: Box, b: Box, room = 0): boolean => a.left < b.right + room && a.right > b.left - room && a.top < b.bottom + room && a.bottom > b.top - room

export const toastWidth = ({ view, side }: Pick<Surroundings, 'view' | 'side'>): number =>
  isNarrow(view) ? view.right - view.left - 2 * PHONE_MARGIN : side ? Math.min(WIDEST, Math.max(NARROWEST, side.right - side.left - 2 * MARGIN)) : WIDEST

const at = (left: number, top: number, size: { width: number; height: number }): Box => ({ left, top, right: left + size.width, bottom: top + size.height })

const spotsOf = (around: Surroundings, size: { width: number; height: number }): Box[] => {
  const { view, side, head, foot, topFirst, avoid } = around
  const low = Math.min(view.bottom, foot) - MARGIN - size.height
  const high = Math.max(view.top, head) + MARGIN
  if (isNarrow(view)) {
    const left = (view.left + view.right - size.width) / 2
    const [bottom, top] = [at(left, low, size), at(left, high, size)]
    // Between the boxes, for a screen that a keyboard leaves almost no room on.
    const beside = avoid.flatMap((box) => [at(left, box.top - MARGIN - size.height, size), at(left, box.bottom + MARGIN, size)])
    return [...(topFirst ? [top, bottom] : [bottom, top]), ...beside]
  }
  const start = (side ? side.left : view.left) + MARGIN
  const end = view.right - 2 * MARGIN - size.width
  return [at(start, low, size), at(start, high, size), at(end, low, size), at(end, high, size)]
}

// The first spot that touches no box with text; without one, a spot clear of the box you type in. A toast that is clear stays where it is, so it does not jump while you reach for Undo.
export const placeOfToast = (around: Surroundings, size: { width: number; height: number }, now: Box | null = null): { left: number; top: number } => {
  const { view, avoid, typing } = around
  const seen = (box: Box) => box.top >= view.top && box.bottom <= view.bottom
  const clearOf = (boxes: readonly Box[]) => (box: Box) => seen(box) && !boxes.some((other) => boxesMeet(box, other, MARGIN / 2))
  const spots = spotsOf(around, size)
  const found = [...(now ? [now] : []), ...spots].find(clearOf(avoid)) ?? spots.find(clearOf(typing ? avoid.slice(0, 1) : [])) ?? spots[0]
  return { left: found.left, top: found.top }
}
