import { type RefObject, useLayoutEffect, useRef } from 'react'
import { type Box, isNarrow, placeOfToast, toastWidth } from './toastPlace'

const TEXT_BOX = 'textarea, [contenteditable="true"], input:not([type]), input:is([type="text"], [type="search"], [type="url"], [type="email"], [type="number"], [type="password"], [type="time"])'
const SIDE = '.sf-side, .sidebar'
const HEADS = '.sf-bar'
const FEET = '.pr-state, .sf-settings > .sf-title > .sf-right'

const boxOf = (element: Element): Box => {
  const { left, top, right, bottom } = element.getBoundingClientRect()
  return { left, top, right, bottom }
}
const isShown = ({ left, top, right, bottom }: Box) => right > left && bottom > top
const all = (selector: string) => [...document.querySelectorAll(selector)]

const viewNow = (): Box => {
  const seen = window.visualViewport
  return seen ? { left: seen.offsetLeft, top: seen.offsetTop, right: seen.offsetLeft + seen.width, bottom: seen.offsetTop + seen.height } : { left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight }
}

// A box with text and the buttons that belong to it: the nearest part around it that has a button, unless that is half the page.
const withButtons = (field: Element, view: Box): Box => {
  const own = boxOf(field)
  const most = (view.bottom - view.top) * 0.6
  for (let part = field.closest('form, .composer') ?? field.parentElement; part && part !== document.body; part = part.parentElement) {
    const box = boxOf(part)
    if (box.bottom - box.top > most) return own
    if (part.querySelector('button')) return box
  }
  return own
}

const place = (toast: HTMLElement, stays: boolean) => {
  const view = viewNow()
  const narrow = isNarrow(view)
  const side = all(SIDE).map(boxOf).find((box) => isShown(box) && box.right - box.left < (view.right - view.left) * 0.45) ?? null
  const active = document.activeElement
  const typing = active !== null && active.matches(TEXT_BOX)
  const fields = [...(typing ? [active] : []), ...all(TEXT_BOX).filter((field) => field !== active)]
  const avoid = fields.map((field) => withButtons(field, view)).filter((box, index) => (typing && index === 0) || (isShown(box) && box.bottom > view.top && box.top < view.bottom))
  // The other toast of the page is not covered either.
  if (toast.matches('.sf-toast')) avoid.push(...all('.toast').map(boxOf))
  const topFirst = narrow && document.querySelector('.sf-overlay') !== null
  const heads = topFirst ? [] : all(HEADS).map(boxOf).filter(isShown)
  const feet = (narrow ? all(FEET).filter((foot) => getComputedStyle(foot).position === 'fixed') : side ? all('.sf-side > footer') : []).map(boxOf).filter(isShown)
  toast.style.maxWidth = `${toastWidth({ view, side: narrow ? null : side })}px`
  const { left, top } = placeOfToast(
    { view, side: narrow ? null : side, avoid, typing, head: Math.max(view.top, ...heads.map((head) => head.bottom)), foot: Math.min(view.bottom, ...feet.map((foot) => foot.top)), topFirst },
    { width: toast.offsetWidth, height: toast.offsetHeight },
    stays ? boxOf(toast) : null,
  )
  Object.assign(toast.style, { left: `${Math.round(left)}px`, top: `${Math.round(top)}px`, bottom: 'auto' })
}

/** Keeps a toast off every box where somebody types, also when you start typing, scroll or open the keyboard while it is shown. */
export const useToastPlace = (shown: unknown): RefObject<HTMLDivElement | null> => {
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const toast = ref.current
    if (!toast) return
    place(toast, false)
    let frame = 0
    const again = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => place(toast, true))
    }
    const events = ['focusin', 'input', 'scroll'] as const
    for (const name of events) document.addEventListener(name, again, { capture: true, passive: true })
    window.addEventListener('resize', again)
    window.visualViewport?.addEventListener('resize', again)
    return () => {
      cancelAnimationFrame(frame)
      for (const name of events) document.removeEventListener(name, again, { capture: true })
      window.removeEventListener('resize', again)
      window.visualViewport?.removeEventListener('resize', again)
    }
  }, [shown])
  return ref
}
