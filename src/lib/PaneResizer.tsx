import type { PointerEvent } from 'react'
import { savePaneWidth, widthAt, type Pane } from './paneWidth'

export const PaneResizer = ({ pane }: { pane: Pane }) => {
  const start = (event: PointerEvent<HTMLDivElement>) => {
    event.preventDefault()
    const handle = event.currentTarget
    handle.setPointerCapture(event.pointerId)
    document.body.classList.add('pane-resizing')
    const move = (next: globalThis.PointerEvent) => savePaneWidth(pane, widthAt(pane, next.clientX, window.innerWidth))
    const stop = () => {
      document.body.classList.remove('pane-resizing')
      handle.removeEventListener('pointermove', move)
      handle.removeEventListener('pointerup', stop)
      handle.removeEventListener('pointercancel', stop)
    }
    handle.addEventListener('pointermove', move)
    handle.addEventListener('pointerup', stop)
    handle.addEventListener('pointercancel', stop)
  }
  return (
    <div
      className={`pane-resizer pane-resizer-${pane}`}
      role="separator"
      aria-orientation="vertical"
      aria-label={pane === 'inspector' ? 'Resize the inspector' : pane === 'side' ? 'Resize the sidebar' : pane === 'chat' ? 'Resize the chat' : 'Resize the side drawer'}
      title="Drag to resize. Double-click to reset."
      onPointerDown={start}
      onDoubleClick={() => savePaneWidth(pane, null)}
    />
  )
}
