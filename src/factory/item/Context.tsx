import type { ClipboardEvent } from 'react'
import { addWorkFile, runWorkStep, updateWork, workRawUrl, type WorkView } from '../../api'
import { namedFile, pastedFiles } from '../../lib/pastedFiles'
import { Btn } from '../ui/kit'
import { useKept } from './store'

const asBase64 = (file: File): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '')
    reader.onerror = () => reject(new Error('The file could not be read'))
    reader.readAsDataURL(file)
  })

const plural = (count: number, word: string) => (count === 0 ? '' : `${count} ${word}${count === 1 ? '' : 's'}`)

export const Context = ({ work, act }: { work: WorkView; act: (run: () => Promise<unknown>) => Promise<unknown> }) => {
  const [notes, setNotes] = useKept(`work:${work.id}`, 'notes', work.notes)
  const [link, setLink] = useKept(`work:${work.id}`, 'link', '')
  const upload = (files: File[]) =>
    act(async () => {
      for (const [index, file] of files.entries()) {
        const named = namedFile(file, index)
        await addWorkFile(work.id, { name: named.name, type: named.type, data: await asBase64(named) })
      }
    })
  const paste = (event: ClipboardEvent) => {
    const pasted = pastedFiles(event)
    if (pasted.length === 0) return
    event.preventDefault()
    void upload(pasted)
  }
  const count = work.links.length + work.files.length + (work.notes ? 1 : 0)
  return (
    <details id="context" className="sf-card">
      <summary>
        Context <span className="sf-muted">· {count === 0 ? 'notes, links and files for Claude' : [plural(work.links.length, 'link'), plural(work.files.length, 'file'), work.notes ? 'notes' : ''].filter(Boolean).join(' · ')}</span>
      </summary>
      <label className="sf-field">
        <span className="sf-muted">Notes</span>
        <textarea rows={4} value={notes} onPaste={paste} onChange={(event) => setNotes(event.target.value)} />
      </label>
      <div className="sf-card-actions">
        <Btn disabled={notes === work.notes} onClick={() => act(() => updateWork(work.id, { notes }))}>
          {notes === work.notes ? 'Saved' : 'Save the notes'}
        </Btn>
      </div>
      <ul>
        {work.links.map((entry) => (
          <li key={entry.url}>
            <a href={entry.url} target="_blank" rel="noreferrer">
              {entry.url}
            </a>{' '}
            <Btn look="ghost" aria-label={`Remove ${entry.url}`} onClick={() => act(() => updateWork(work.id, { removeLink: entry.url }))}>
              Remove
            </Btn>
          </li>
        ))}
        {work.files.map((file) => (
          <li key={file.name}>
            <a href={workRawUrl(work.id, file.name, 'files')} target="_blank" rel="noreferrer">
              {file.name}
            </a>
          </li>
        ))}
      </ul>
      {['idea', 'task'].includes(work.kind) && work.teamMachineName && work.design.length === 0 && work.links.some((entry) => entry.kind === 'canvas') && (
        <div>
          <Btn
            disabled={work.running}
            title="Claude on this machine cannot open claude.ai links. Claude on the team machine reads it and saves a copy here."
            onClick={() => act(() => runWorkStep(work.id, { step: 'design', then: { step: 'ask', text: `I had the claude.ai link read for you on ${work.teamMachineName}; its copy is saved on this machine in ~/.pr-review/work/${work.id}/design. Read it and go on with what I asked.` } }))}
          >
            Read the claude.ai link on {work.teamMachineName}
          </Btn>
        </div>
      )}
      <div className="sf-section-head">
        <input value={link} onChange={(event) => setLink(event.target.value)} placeholder="Paste a link" aria-label="Add a link" style={{ flex: 1, width: 'auto' }} />
        <Btn disabled={!link.trim()} onClick={() => act(() => updateWork(work.id, { addLink: link.trim() }).then(() => setLink('')))}>
          Add link
        </Btn>
        <input type="file" multiple aria-label="Add a file" style={{ width: 'auto' }} onChange={(event) => {
          void upload([...(event.target.files ?? [])])
          event.target.value = ''
        }} />
      </div>
    </details>
  )
}
