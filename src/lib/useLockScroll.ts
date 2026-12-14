import { useEffect } from 'react'

let held = 0
let before = ''

// Several sheets can be open over each other. The page scrolls again when the last one closes, whichever goes first.
export const lockScroll = (style: { overflow: string }): (() => void) => {
  if (held === 0) before = style.overflow
  held += 1
  style.overflow = 'hidden'
  return () => {
    held -= 1
    if (held === 0) style.overflow = before
  }
}

export const useLockScroll = (active: boolean) => {
  useEffect(() => (active ? lockScroll(document.body.style) : undefined), [active])
}
