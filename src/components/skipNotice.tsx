import type { SkipFile } from '../api'
import type { Notice } from './pr/StateBar'

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`

/** Builder files that can skip the review: a row of the strip, with the files under it. */
export const skipNotice = (files: SkipFile[], onApply: () => void, onDismiss: () => void): Notice => ({
  id: 'skip-builders',
  label: 'Files that build test data can skip review',
  sub: `${plural(files.reduce((sum, file) => sum + file.keys.length, 0), 'line')} in ${plural(files.length, 'file')}`,
  shape: 'waiting',
  actions: [
    { label: 'Not for this PR', look: 'ghost', run: onDismiss },
    { label: 'Mark them viewed', hint: 'Marks those lines as viewed. You can undo it.', run: onApply },
  ],
  body: (
    <ul className="skip-files">
      {files.map((file) => (
        <li key={file.path}>
          <code>{file.path}</code> <span className="sf-muted">{plural(file.keys.length, 'line')}</span>
        </li>
      ))}
    </ul>
  ),
})
