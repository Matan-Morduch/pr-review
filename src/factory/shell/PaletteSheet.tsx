import { useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { openPage } from '../../lib/pageHistory'
import { Mark, Pill } from '../ui/kit'
import { matchesOf, type PaletteEntry, stepOf } from './palette'

export const Palette = ({ entries, onClose }: { entries: PaletteEntry[]; onClose: () => void }) => {
  const [query, setQuery] = useState('')
  const [at, setAt] = useState(0)
  const found = useMemo(() => matchesOf(entries, query), [entries, query])
  const current = Math.min(at, Math.max(0, found.length - 1))
  useEffect(() => {
    document.getElementById(`sf-palette-${current}`)?.scrollIntoView({ block: 'nearest' })
  }, [current, found])
  const choose = (entry: PaletteEntry | undefined) => {
    if (!entry) return
    onClose()
    if (entry.href) openPage(entry.href)
    else void entry.run?.()
  }
  return createPortal(
    <div className="sf sf-overlay" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <div className="sf-palette" role="dialog" aria-modal="true" aria-label="Open anything or run a command">
        <input
          autoFocus
          role="combobox"
          aria-expanded="true"
          aria-controls="sf-palette-list"
          aria-activedescendant={found[current] ? `sf-palette-${current}` : undefined}
          placeholder="Open a PR, ticket or command…"
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="off"
          spellCheck={false}
          value={query}
          onChange={(event) => {
            setQuery(event.target.value)
            setAt(0)
          }}
          onKeyDown={(event) => {
            const step = stepOf(event.key, current, found.length)
            if (step !== null) setAt(step)
            else if (event.key === 'Enter') choose(found[current])
            else if (event.key === 'Escape') onClose()
            else return
            event.preventDefault()
            event.stopPropagation()
          }}
        />
        <ul id="sf-palette-list" role="listbox">
          {found.map((entry, position) => (
            <li key={entry.id} id={`sf-palette-${position}`} role="option" aria-selected={position === current} onMouseMove={() => setAt(position)} onClick={() => choose(entry)}>
              {entry.tone ? <Mark tone={entry.tone} /> : <span className="sf-mark" />}
              <div>
                <b>{entry.title}</b> {entry.kind && <Pill>{entry.kind}</Pill>}
                {entry.detail && <div className="sf-row-detail">{entry.detail}</div>}
              </div>
              {position === current && <span className="sf-muted">↵</span>}
            </li>
          ))}
          {found.length === 0 && <li className="sf-muted">Nothing found. Paste a PR link, or type a ticket like ANCR-1234.</li>}
        </ul>
      </div>
    </div>,
    document.body,
  )
}
