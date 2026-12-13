import { useState } from 'react'
import type { SkipFile } from '../api'

interface Props {
  files: SkipFile[]
  onApply: () => void
  onDismiss: () => void
}

export const SkipBanner = ({ files, onApply, onDismiss }: Props) => {
  const [open, setOpen] = useState(false)
  const lines = files.reduce((sum, file) => sum + file.keys.length, 0)
  return (
    <div className="banner skip-banner">
      <div className="skip-line">
        <span>
          Builder files can skip review: {lines} line{lines === 1 ? '' : 's'} in {files.length} file{files.length === 1 ? '' : 's'}.
        </span>
        <button className="link-button" onClick={() => setOpen((shown) => !shown)}>
          {open ? 'Hide the files' : 'Show the files'}
        </button>
        <span className="file-spacer" />
        <button className="btn" onClick={onApply} title="Marks those lines as viewed. You can undo it.">
          Mark them viewed
        </button>
        <button className="btn" onClick={onDismiss}>
          Not for this PR
        </button>
      </div>
      {open && (
        <ul className="skip-files">
          {files.map((file) => (
            <li key={file.path}>
              <code>{file.path}</code> <span className="muted">{file.keys.length} line{file.keys.length === 1 ? '' : 's'}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
