export type Pane = 'drawer' | 'side' | 'inspector' | 'chat'

export const PANES: Record<Pane, { variable: string; key: string; min: number }> = {
  drawer: { variable: '--drawer', key: 'pr-review.width.drawer', min: 220 },
  side: { variable: '--side', key: 'pr-review.width.side', min: 200 },
  inspector: {
    variable: '--inspector',
    key: 'pr-review.width.inspector',
    min: 300,
  },
  chat: { variable: '--chat', key: 'pr-review.width.chat', min: 300 },
}

const READING_ROOM = 480

const clamp = (pane: Pane, width: number, viewport: number) => Math.round(Math.max(PANES[pane].min, Math.min(width, viewport - READING_ROOM)))

export const widthAt = (pane: Pane, pointerX: number, viewport: number): number => clamp(pane, pane === 'inspector' || pane === 'chat' ? viewport - pointerX : pointerX, viewport)

export const storedWidth = (pane: Pane, saved: string | null): number | null => {
  const width = Number(saved)
  return saved && Number.isFinite(width) ? Math.max(PANES[pane].min, Math.round(width)) : null
}

export const applyPaneWidth = (pane: Pane, width: number | null) => {
  const style = document.documentElement.style
  if (width === null) style.removeProperty(PANES[pane].variable)
  else style.setProperty(PANES[pane].variable, `${width}px`)
}

export const restorePaneWidths = () => {
  for (const pane of Object.keys(PANES) as Pane[]) applyPaneWidth(pane, storedWidth(pane, window.localStorage.getItem(PANES[pane].key)))
}

export const savePaneWidth = (pane: Pane, width: number | null) => {
  if (width === null) window.localStorage.removeItem(PANES[pane].key)
  else window.localStorage.setItem(PANES[pane].key, String(width))
  applyPaneWidth(pane, width)
}
