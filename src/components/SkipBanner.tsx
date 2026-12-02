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
      <div>
        <strong>Setting changed: builder files skip review.</strong> This PR already has a review order, so nothing was marked. Applying marks {lines} line
        {lines === 1 ? '' : 's'} in {files.length} builder file{files.length === 1 ? '' : 's'} as viewed; steps that hold only those lines show as done.{' '}
        <button className="link-button" onClick={() => setOpen((shown) => !shown)}>
          {open ? 'Hide the files' : 'Show the files'}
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
      <div className="skip-actions">
        <button className="btn btn-primary" onClick={onApply}>
          Apply to this PR
        </button>
        <button className="btn" onClick={onDismiss}>
          Not for this PR
        </button>
      </div>
    </div>
  )
}
