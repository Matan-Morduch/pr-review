import { useEffect, useState } from 'react'
import { type CloseRow, type CloseRun, type Outcome, outcomesOf } from '../closeSheet'
import { failedRows } from '../rowRun'
import type { ItemDetail } from '../itemTypes'
import { call, useResource } from '../shell/api'
import { Btn, Loading, Pill, Problem, Segmented, Sheet } from '../ui/kit'
import { readKept, saveKept } from './store'
import { RESULT_TONE, resultText, useSheetKey } from './sheets'

interface Answer {
  run: CloseRun | null
  ticketState?: string | null
  reply?: string
  rows?: CloseRow[]
  flagNote?: string
}

export const CloseSheet = ({ item, onClose, onDone, openReport }: { item: ItemDetail; onClose: () => void; onDone: () => Promise<void>; openReport: (() => Promise<unknown>) | null }) => {
  const key = useSheetKey('close')
  const [outcome, setOutcome] = useState<Outcome>('fixed')
  const [picked, setPicked] = useState<Record<string, boolean>>({})
  const [reply, setReply] = useState<string | null>(() => readKept(item.id, 'close-reply') || null)
  const write = (text: string) => {
    setReply(text)
    saveKept(item.id, 'close-reply', text)
  }
  const [rows, setRows] = useState<CloseRow[] | null>(null)
  const [failure, setFailure] = useState<string | null>(null)
  const answer = useResource<Answer>(`/item/close?${new URLSearchParams({ id: item.id, key, outcome })}`, 1000)
  const run = answer.data?.run ?? null
  useEffect(() => {
    if (answer.data?.rows) setRows(answer.data.rows)
  }, [answer.data?.rows])
  const shown = rows ?? []
  const isOn = (row: CloseRow) => picked[row.id] ?? row.on
  const failed = run ? failedRows(run) : []
  const finished = run?.results.archive?.state === 'done' || (run !== null && !run.running && failed.length === 0)
  const start = async () => {
    setFailure(null)
    try {
      await call('/item/close', { id: item.id, key, outcome, rows: run ? run.rows : shown.filter(isOn).map((row) => row.id), ...(reply === null ? {} : { reply }) })
      await answer.reload()
    } catch (error) {
      setFailure(error instanceof Error ? error.message : String(error))
    }
  }
  const leave = async () => {
    if (finished) saveKept(item.id, 'close-reply', '')
    onClose()
    await onDone()
  }
  const text = reply ?? answer.data?.reply ?? ''
  return (
    <Sheet
      title={`Close ${item.title}`}
      onClose={() => void leave()}
      actions={
        finished ? (
          <Btn look="primary" onClick={leave}>
            Finish
          </Btn>
        ) : (
          <>
            <Btn onClick={leave}>Not yet</Btn>
            <Btn look="primary" disabled={run?.running === true || (!run && !answer.data?.rows) || (!run && !shown.some(isOn))} onClick={start}>
              {run?.running ? 'Closing…' : failed.length > 0 ? `Try the ${failed.length} that failed again` : 'Close it'}
            </Btn>
          </>
        )
      }
    >
      {item.ticket && <span className="sf-muted">{item.ticket}</span>}
      {!run && <Segmented label="How it ended" value={outcome} onChange={setOutcome} choices={outcomesOf(item.kind)} />}
      {!rows && !answer.error && <Loading>Checking the ticket…</Loading>}
      <ul className="sf-group" hidden={shown.length === 0}>
        {shown
          .filter((row) => !run || run.rows.includes(row.id))
          .map((row) => {
            const result = run?.results[row.id]
            return (
              <li key={row.id} className="sf-check">
                <input type="checkbox" id={`close-${row.id}`} checked={isOn(row)} disabled={run !== null} onChange={(event) => setPicked({ ...picked, [row.id]: event.target.checked })} />
                <label htmlFor={`close-${row.id}`}>{row.label}</label>
                <span className="sf-right">
                  {result ? <Pill tone={RESULT_TONE[result.state]}>{resultText(result, row.id === 'reply' ? 'Posted' : /^(flag|repair):/.test(row.id) ? 'Ticked' : row.id.startsWith('cancel:') ? 'Canceled' : 'Finished')}</Pill> : <span className="sf-muted">{run ? (row.id === 'archive' ? 'after the rest' : 'waiting') : row.note}</span>}
                </span>
              </li>
            )
          })}
      </ul>
      {!run && shown.some((row) => row.id === 'reply' && isOn(row)) && (
        <label className="sf-field">
          <span className="sf-muted">The reply, posted as you</span>
          <textarea value={text} rows={3} onChange={(event) => write(event.target.value)} />
        </label>
      )}
      {answer.data?.flagNote && !run && <span className="sf-muted">{answer.data.flagNote}</span>}
      {answer.data?.ticketState && !run && <span className="sf-muted">Ticket state checked just now: {answer.data.ticketState}</span>}
      {openReport && !run && <Btn look="ghost" onClick={openReport}>What is still open</Btn>}
      <Problem>{failure ?? answer.error}</Problem>
    </Sheet>
  )
}
