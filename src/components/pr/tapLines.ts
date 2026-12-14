import { useEffect } from 'react'

const TAPPED = 'data-tapped'

// A phone has no pointer to hover with and no ⌘ to hold. The first tap on a line picks it and shows its comment button;
// a tap on a name in the picked line opens what the name points to. A mouse click picks nothing.
export const useTapLines = (active: boolean) => {
  useEffect(() => {
    if (!active) return
    let touched = false
    const onDown = (event: PointerEvent) => {
      touched = event.pointerType === 'touch'
    }
    const onClick = (event: MouseEvent) => {
      if (!touched || !(event.target instanceof Element) || !event.target.closest('.layout')) return
      const row = event.target.closest('.diff-row .code')?.closest('.diff-row')
      if (!row && event.target.closest('.diff-row')) return
      document.querySelectorAll(`[${TAPPED}]`).forEach((other) => other !== row && other.removeAttribute(TAPPED))
      row?.setAttribute(TAPPED, '')
    }
    document.addEventListener('pointerdown', onDown, true)
    document.addEventListener('click', onClick)
    return () => {
      document.removeEventListener('pointerdown', onDown, true)
      document.removeEventListener('click', onClick)
    }
  }, [active])
}

/** True for a tap inside the line that was already picked. It must run before the listener above, which is on the document. */
export const isTapInPickedLine = (event: object) => 'target' in event && event.target instanceof Element && event.target.closest(`.diff-row[${TAPPED}]`) !== null
