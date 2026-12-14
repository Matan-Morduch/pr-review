import { useEffect, useState } from 'react'
import { type HandOverDraft, type HandOverRun, messageFor, TICKET_HERE, personName } from '../handOver'
import type { ItemDetail } from '../itemTypes'
import { failedRows } from '../rowRun'
import { call, useResource } from '../shell/api'
import { Btn, Pill, Sheet } from '../ui/kit'
import { useKept } from './store'
import { RESULT_TONE, resultText, useSheetKey } from './sheets'

interface Answer {
  run: HandOverRun | null
  people?: string[]
  ticket?: string | null
  draft?: HandOverDraft
  rows?: string[]
}

const parse = (text: string): Partial<HandOverDraft> => {
  try {
    return JSON.parse(text || '{}') as Partial<HandOverDraft>
  } catch {
    return {}
  }
}

export const HandOver = ({ item, onClose, onDone }: { item: ItemDetail; onClose: () => void; onDone: () => Promise<void> }) => {
  const key = useSheetKey('hand')
  const answer = useResource<Answer>(`/item/hand-over?${new URLSearchParams({ id: item.id, key })}`, 1000)
  const [kept, setKept] = useKept(`work:${item.workId}`, 'hand-over', '')
  const [first, setFirst] = useState<Answer | null>(null)
  const [failure, setFailure] = useState<string | null>(null)
  useEffect(() => {
    if (answer.data?.draft) setFirst((before) => before ?? answer.data)
  }, [answer.data])
  const run = answer.data?.run ?? null
  const draft: HandOverDraft | null = first?.draft ? { ...first.draft, ...parse(kept) } : null
  const change = (part: Partial<HandOverDraft>) => setKept(JSON.stringify({ ...parse(kept), ...part }))
  const failed = run ? failedRows(run) : []
  const over = run !== null && !run.running && failed.length === 0
  const leave = async () => {
    onClose()
    if (over) setKept('')
    await onDone()
  }
  const send = async () => {
    setFailure(null)
    try {
      await call('/item/hand-over', { id: item.id, key, ...draft })
      await answer.reload()
    } catch (error) {
      setFailure(error instanceof Error ? error.message : String(error))
    }
  }
  const ticket = first?.ticket ?? null
  const label = (row: string) => (row === 'ticket' ? 'Create a Linear ticket' : row === 'assign' ? `Assign ${ticket ?? 'it'} to ${personName(draft?.to ?? '') || 'them'}` : `DM ${personName(draft?.to ?? '').split(' ')[0] || 'them'} in Slack`)
  return (
    <Sheet
      wide
      title={draft?.to ? `Hand over to ${personName(draft.to)}` : 'Hand over'}
      onClose={() => void leave()}
      actions={
        over ? (
          <Btn look="primary" onClick={leave}>
            Finish
          </Btn>
        ) : (
          <>
            <Btn onClick={leave}>{run ? 'Not yet' : 'Cancel'}</Btn>
            <Btn look="primary" disabled={!draft?.to || !draft.message.trim() || run?.running === true} onClick={send}>
              {run?.running ? 'Sending…' : failed.length > 0 ? 'Retry from the failed one' : ticket ? 'Send and assign' : 'Create, assign and send'}
            </Btn>
          </>
        )
      }
    >
      <span className="sf-muted">Nothing goes out until you confirm. This is all that will be written outside the app.</span>
      {!draft && !answer.error && <span className="sf-muted">Preparing…</span>}
      {draft && (
        <>
          <ul className="sf-group" aria-label="What goes out">
            {(run?.rows ?? first?.rows ?? []).map((row) => {
              const result = run?.results[row]
              return (
                <li key={row} className="sf-check">
                  <span>{label(row)}</span>
                  <span className="sf-right">{result ? <Pill tone={RESULT_TONE[result.state]}>{resultText(result)}</Pill> : <span className="sf-muted">{run ? 'waits for the one before' : 'not sent yet'}</span>}</span>
                </li>
              )
            })}
          </ul>
          {!run && (
            <>
              <label className="sf-field">
                <span className="sf-muted">Who</span>
                <select value={draft.to} onChange={(event) => change({ to: event.target.value, message: messageFor(draft, event.target.value) })}>
                  <option value="">Pick a teammate</option>
                  {first?.people?.map((person) => <option key={person} value={person}>{personName(person)}</option>)}
                </select>
              </label>
              {!ticket && (
                <>
                  <label className="sf-field">
                    <span className="sf-muted">Title of the ticket</span>
                    <input value={draft.title} onChange={(event) => change({ title: event.target.value })} />
                  </label>
                  <label className="sf-field">
                    <span className="sf-muted">The ticket</span>
                    <textarea rows={5} value={draft.description} onChange={(event) => change({ description: event.target.value })} />
                  </label>
                </>
              )}
              <label className="sf-field">
                <span className="sf-muted">
                  Message to {personName(draft.to) || 'them'}
                  {!ticket && `. ${TICKET_HERE} becomes the new ticket and its link`}
                </span>
                <textarea rows={3} value={draft.message} onChange={(event) => change({ message: event.target.value })} />
              </label>
            </>
          )}
        </>
      )}
      {(failure ?? answer.error) && <span role="alert">{failure ?? answer.error}</span>}
    </Sheet>
  )
}
