import { useEffect, useRef } from 'react'
import { type SourceRef, useFileSource } from './useFileSource'

export interface Peek {
  path: string
  line: number
  title: string
  note?: string
}

interface Props {
  peek: Peek
  source: SourceRef | undefined
  onClose: () => void
}

const LINES_ABOVE = 12
const LINES_BELOW = 28

const escapeText = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

export const PeekSource = ({ peek, source, onClose }: Props) => {
  const { source: file, error } = useFileSource(source, peek.path, true)
  const target = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.stopPropagation()
      onClose()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [onClose])
  useEffect(() => {
    target.current?.scrollIntoView({ block: 'center' })
  }, [file, peek])
  const first = Math.max(1, peek.line - LINES_ABOVE)
  const last = file ? Math.min(file.lines.length, peek.line + LINES_BELOW) : peek.line
  const numbers = Array.from({ length: Math.max(0, last - first + 1) }, (_, position) => first + position)
  return (
    <div className="menu-backdrop" onClick={onClose}>
      <div className="peek" onClick={(event) => event.stopPropagation()}>
        <header className="peek-head">
          <strong>{peek.title}</strong>
          <span className="muted peek-path" title={peek.path}>
            {peek.path}:{peek.line}
          </span>
          <span className="file-spacer" />
          <span className="muted">{peek.note ?? 'not changed in this PR'}</span>
          <button type="button" className="link-button" onClick={onClose} title="Close (Esc)">
            Close
          </button>
        </header>
        {error && <div className="banner banner-error">Could not read the file: {error}</div>}
        {!file && !error && <div className="muted peek-wait">Reading the file…</div>}
        {file && (
          <div className="peek-body">
            {numbers.map((number) => (
              <div className={`diff-row diff-extra${number === peek.line ? ' peek-target' : ''}`} key={number} ref={number === peek.line ? target : undefined}>
                <div className="gutter gutter-static">
                  <span className="num">{number}</span>
                </div>
                <code className="code">
                  <span className="sign"> </span>
                  <span className="code-inner" dangerouslySetInnerHTML={{ __html: file.html.get(number) ?? escapeText(file.lines[number - 1] ?? '') }} />
                </code>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
