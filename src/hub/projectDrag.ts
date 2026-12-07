import type { DragEvent } from 'react'

export type DropSide = 'above' | 'below'

export const sideOf = (event: DragEvent<HTMLElement>): DropSide => {
  const box = event.currentTarget.getBoundingClientRect()
  return event.clientY < box.top + box.height / 2 ? 'above' : 'below'
}

export interface ProjectDrag {
  dragging: string | null
  over: { ticket: string; side: DropSide } | null
  start: (ticket: string) => void
  hover: (ticket: string, side: DropSide) => void
  drop: (ticket: string, side: DropSide) => void
  end: () => void
  nudge: (ticket: string, by: -1 | 1) => void
}
