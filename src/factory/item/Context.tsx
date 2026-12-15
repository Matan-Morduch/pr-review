import type { ClipboardEvent } from 'react'
import { addWorkFile, runWorkStep, updateWork, workRawUrl, type WorkView } from '../../api'
import { namedFile, pastedFiles } from '../../lib/pastedFiles'
import { slackHref } from '../../lib/slackLink'
import { cleanLink, type LinkKind } from '../../work/work'
import { Btn, Pill } from '../ui/kit'
import { useKept } from './store'

const asBase64 = (file: File): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '')
    reader.onerror = () => reject(new Error('The file could not be read'))
    reader.readAsDataURL(file)
  })

const LINK_LABEL: Record<LinkKind, string> = { linear: 'Linear', slack: 'Slack', sentry: 'Sentry', canvas: 'Design canvas', pr: 'Pull request', other: 'Link' }

const plural = (count: number, word: string) => (count === 0 ? '' : `${count} ${word}${count === 1 ? '' : 's'}`)

export const Context = ({ work, act, open = false, focusLink = false }: { work: WorkView; act: (run: () => Promise<unknown>) => Promise<unknown>; open?: boolean; focusLink?: boolean }) => {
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
  const count = work.links.length + work.files.length + (work.notes ? 1 : 0)
  return (
    <details id="context" className="sf-card sf-context" open={open || undefined}>
      <summary>
        <b>Context</b> <span className="sf-muted">· {count === 0 ? 'notes, links and files for Claude' : [plural(work.links.length, 'link'), plural(work.files.length, 'file'), work.notes ? 'notes' : ''].filter(Boolean).join(' · ')}</span>
      </summary>
      <label className="sf-field">
        <span className="sf-muted">Notes</span>
        <textarea rows={4} value={notes} onPaste={paste} onChange={(event) => setNotes(event.target.value)} onBlur={() => notes !== work.notes && void act(() => updateWork(work.id, { notes }))} />
      </label>
      <div className="sf-card-actions">
        <Btn disabled={notes === work.notes} onClick={() => act(() => updateWork(work.id, { notes }))}>
          {notes === work.notes ? 'Saved' : 'Save the notes'}
        </Btn>
      </div>
      {work.links.length + work.files.length > 0 && (
        <ul>
          {work.links.map((entry) => (
            <li key={entry.url}>
              <Pill>{LINK_LABEL[entry.kind]}</Pill>
              <span>
                <a href={slackHref(entry.url)} target={slackHref(entry.url) === entry.url ? '_blank' : undefined} rel="noreferrer">
                  {entry.url}
                </a>{' '}
                {!entry.sentAt && <span className="sf-muted">· Claude has not read it yet</span>}
              </span>
              <Btn look="ghost" aria-label={`Remove ${entry.url}`} onClick={() => act(() => updateWork(work.id, { removeLink: entry.url }))}>
                Remove
              </Btn>
            </li>
          ))}
          {work.files.map((file) => (
            <li key={file.name}>
              <span>
                <a href={workRawUrl(work.id, file.name, 'files')} target="_blank" rel="noreferrer">
                  {file.name}
                </a>{' '}
                {!file.sentAt && <span className="sf-muted">· Claude has not read it yet</span>}
              </span>
            </li>
          ))}
        </ul>
      )}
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
        <input value={link} onChange={(event) => setLink(event.target.value)} onKeyDown={(event) => event.key === 'Enter' && void addLinks()} placeholder="Paste a link, or several" aria-label="Add a link" autoFocus={focusLink} />
        <Btn disabled={!link.trim()} onClick={addLinks}>
          Add link
        </Btn>
        <input type="file" multiple aria-label="Add a file" onChange={(event) => {
          void upload([...(event.target.files ?? [])])
          event.target.value = ''
        }} />
      </div>
    </details>
  )
}
