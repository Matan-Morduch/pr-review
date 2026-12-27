import type { ReactNode } from 'react'
import { Mark, type Tone } from './kit'
import './foldRow.css'

// One line that stands for the rows under it. The whole line opens and closes them.
export const FoldRow = ({ tone, title, detail, end, open, label, onToggle }: { tone: Tone; title: ReactNode; detail?: ReactNode; end?: ReactNode; open: boolean; label: string; onToggle: () => void }) => (
  <li className="sf-row sf-ticket-head sf-fold">
    <button type="button" aria-expanded={open} aria-label={label} onClick={onToggle} data-repeat>
      <span className="sf-fold-chevron" aria-hidden="true">
        ›
      </span>
      <Mark tone={tone} />
      <span className="sf-fold-text">
        <span className="sf-row-title">{title}</span>
        {detail && <span className="sf-row-detail">{detail}</span>}
      </span>
      {end}
    </button>
  </li>
)
