import type { PointerEvent as ReactPointerEvent } from 'react'

const STORAGE_KEY = 'pr-review.comment-width'
const VARIABLE = '--inline-box-width'
export const START_WIDTH = 780
const SIDE_PADDING = 112

const apply = (width: number) => document.documentElement.style.setProperty(VARIABLE, `${width}px`)

export const commentWidth = (): number => {
  try {
    const width = Number(window.localStorage.getItem(STORAGE_KEY))
    return Number.isFinite(width) && width > START_WIDTH ? width : START_WIDTH
  } catch {
    return START_WIDTH
  }
}

const remember = (width: number) => {
  try {
    window.localStorage.setItem(STORAGE_KEY, String(width))
  } catch {
    return
  }
}

apply(commentWidth())

const startDrag = (press: ReactPointerEvent<HTMLDivElement>) => {
  const handle = press.currentTarget
  const room = (handle.parentElement?.clientWidth ?? 0) - SIDE_PADDING
  const from = Math.min(commentWidth(), Math.max(room, START_WIDTH))
  const startX = press.clientX
  let width = from
  press.preventDefault()
  handle.setPointerCapture(press.pointerId)
  handle.classList.add('inline-resize-active')
  const move = (event: PointerEvent) => {
    width = Math.round(Math.min(Math.max(from + event.clientX - startX, START_WIDTH), Math.max(room, START_WIDTH)))
    apply(width)
  }
  const end = () => {
    handle.removeEventListener('pointermove', move)
    handle.classList.remove('inline-resize-active')
    remember(width)
  }
  handle.addEventListener('pointermove', move)
  handle.addEventListener('pointerup', end, { once: true })
  handle.addEventListener('pointercancel', end, { once: true })
}

export const setCommentWidth = (width: number) => {
  apply(width)
  remember(width)
}

const reset = () => setCommentWidth(START_WIDTH)

export const InlineResizeHandle = () => (
  <div
    className="inline-resize"
    role="separator"
    aria-orientation="vertical"
    aria-label="Width of comments and questions"
    title="Drag to make comments and questions wider. Double-click for the normal width."
    onPointerDown={startDrag}
    onDoubleClick={reset}
  />
)
