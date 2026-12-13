import { jsonWords, splitHanded, withoutMarks } from '../lib/plainRun'
import { ScreenFullIcon, ScreenNormalIcon } from '@primer/octicons-react'
import { type ReactNode, useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { keyHint, keyPressed } from '../lib/settings'
import { ClaudeText } from './Markdown'
import { readableSessionLines } from '../work/sessionsView'

export const ClaudeFull = ({ text, onClose, title = 'Claude', children }: { text: string; onClose: () => void; title?: string; children?: ReactNode }) => {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' || keyPressed('leaveFullScreen', event, 'always') || keyPressed('fullScreen', event) || keyPressed('fullScreenAlt', event)) {
        event.preventDefault()
        event.stopPropagation()
        onClose()
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [onClose])
  return createPortal(
    <div className="console-full" role="dialog" aria-label={`${title} in full screen`}>
      <header className="console-full-head">
        <strong>{title}</strong>
        {children}
        <span className="file-spacer" />
        <button className="icon-button" onClick={onClose} title={`Leave full screen${keyHint('leaveFullScreen', 'fullScreen', 'fullScreenAlt')}`} aria-label="Leave full screen">
          <ScreenNormalIcon size={16} />
        </button>
      </header>
      <div className="console-full-body">
        <ClaudeText text={text} />
      </div>
    </div>,
    document.body,
  )
}

export const ClaudeAnswer = ({ text: answer, title }: { text: string; title?: string }) => {
  const { text: said, handed } = splitHanded(withoutMarks(readableSessionLines(answer)))
  const words = handed === null ? '' : jsonWords(handed) || 'Nothing to report.'
  const text = said || words
  const [full, setFull] = useState(false)
  return (
    <div className="claude-answer">
      <button className="icon-button claude-answer-expand" onClick={() => setFull(true)} title="Full screen: only this answer" aria-label="Show this answer in full screen">
        <ScreenFullIcon size={14} />
      </button>
      <ClaudeText text={text} />
      {said && words && (
        <details className="claude-handed">
          <summary className="muted">What Claude handed to the app</summary>
          <ClaudeText text={words} />
        </details>
      )}
      {full && <ClaudeFull text={text} title={title} onClose={() => setFull(false)} />}
    </div>
  )
}
