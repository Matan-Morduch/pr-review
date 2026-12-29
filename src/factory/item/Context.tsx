import type { ClipboardEvent } from 'react'
import { addWorkFile, runWorkStep, updateWork, workRawUrl, type WorkView } from '../../api'
import { namedFile, pastedFiles } from '../../lib/pastedFiles'
import { slackHref } from '../../lib/slackLink'
import { cleanLink, designReadOf, type LinkKind } from '../../work/work'
import { Btn, Label, Pill } from '../ui/kit'
import { linkStatusOf } from './linkStatus'
import { useKept } from './store'
import './context.css'

const asBase64 = (file: File): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '')
    reader.onerror = () => reject(new Error('The file could not be read'))
    reader.readAsDataURL(file)
  })

const LINK_LABEL: Record<LinkKind, string> = { linear: 'Linear', slack: 'Slack', sentry: 'Sentry', canvas: 'Design', pr: 'PR', other: 'Link' }

export const Context = ({ work, act, focusLink = false }: { work: WorkView; act: (run: () => Promise<unknown>) => Promise<unknown>; focusLink?: boolean }) => {
  const [notes, setNotes] = useKept(`work:${work.id}`, 'notes', work.notes)
  const [link, setLink] = useKept(`work:${work.id}`, 'link', '')
  const upload = (files: File[]) =>
    act(async () => {
      for (const [index, file] of files.entries()) {
        const named = namedFile(file, index)
        await addWorkFile(work.id, { name: named.name, type: named.type, data: await asBase64(named) })
      }
    })
  const addLinks = () =>
    act(async () => {
      const links = link.split(/\s+/).filter(Boolean)
      const bad = links.find((entry) => cleanLink(entry) === null)
      if (bad) throw new Error(`"${bad}" is not a web link`)
      for (const entry of links) await updateWork(work.id, { addLink: entry })
      setLink('')
    })
  const paste = (event: ClipboardEvent) => {
    const pasted = pastedFiles(event)
    if (pasted.length === 0) return
    event.preventDefault()
    void upload(pasted)
  }
  const saved = notes === work.notes
  const readDesign = () => act(() => runWorkStep(work.id, designReadOf(work)))
  return (
    <>
      <Label>Links</Label>
      <ul id="context" className="sf-group sf-docs-list sf-docs-links" aria-label="Links">
        {work.links.map((entry) => {
          const status = linkStatusOf(work, entry)
          return (
            <li key={entry.url} className="sf-docs-link">
              <Pill tone={entry.kind === 'canvas' && status.tone === 'you' ? 'you' : undefined}>{LINK_LABEL[entry.kind]}</Pill>
              <a href={slackHref(entry.url)} target={slackHref(entry.url) === entry.url ? '_blank' : undefined} rel="noreferrer" title={entry.url}>
                {entry.url.replace(/^https?:\/\//, '')}
              </a>
              <span className={`sf-docs-status ${status.tone ?? ''}`.trim()} title={status.full}>
                {status.text}
              </span>
              <span className="sf-docs-actions">
                {status.canRead && (
                  <Btn disabled={work.running || work.teamRunning} title={`Claude here cannot open claude.ai links. Claude on ${work.teamMachineName} reads it and saves a copy here. If its account may not open the link, your other machines try.`} onClick={readDesign}>
                    Read it now
                  </Btn>
                )}
                <Btn look="ghost" aria-label={`Remove ${entry.url}`} onClick={() => act(() => updateWork(work.id, { removeLink: entry.url }))}>
                  Remove
                </Btn>
              </span>
            </li>
          )
        })}
        <li className="sf-docs-add">
          <input value={link} onChange={(event) => setLink(event.target.value)} onKeyDown={(event) => event.key === 'Enter' && void addLinks()} placeholder="Paste a link, or several" aria-label="Add a link" autoFocus={focusLink} />
          <Btn disabled={!link.trim()} onClick={addLinks}>
            Add link
          </Btn>
        </li>
      </ul>
      <Label>Notes</Label>
      <div className="sf-card sf-docs-notes">
        <textarea rows={4} value={notes} aria-label="Notes for Claude" placeholder="Anything Claude should know. Paste a picture to add it as a file." onPaste={paste} onChange={(event) => setNotes(event.target.value)} onBlur={() => !saved && void act(() => updateWork(work.id, { notes }))} />
        <div className="sf-docs-foot">
          {saved ? (
            work.notes && <span className="sf-muted">Saved</span>
          ) : (
            <Btn onClick={() => act(() => updateWork(work.id, { notes }))}>Save the notes</Btn>
          )}
        </div>
      </div>
      <Label>Files</Label>
      <ul className="sf-group sf-docs-list" aria-label="Files">
        {work.files.map((file) => (
          <li key={file.name} className="sf-docs-link sf-docs-file">
            <a href={workRawUrl(work.id, file.name, 'files')} target="_blank" rel="noreferrer">
              {file.name}
            </a>
            <span className="sf-docs-status">{file.sentAt ? 'Sent to Claude' : 'Not read yet'}</span>
          </li>
        ))}
        <li className="sf-docs-add">
          <label className="sf-btn sf-docs-pick">
            Add files
            <input
              type="file"
              multiple
              aria-label="Add a file"
              onChange={(event) => {
                void upload([...(event.target.files ?? [])])
                event.target.value = ''
              }}
            />
          </label>
          <span className="sf-muted">{work.files.length === 0 ? 'No files yet' : ''}</span>
        </li>
      </ul>
    </>
  )
}
