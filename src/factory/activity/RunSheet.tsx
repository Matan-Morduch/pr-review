import { useCallback, useEffect, useRef, useState } from 'react'
import { draftText, writeDraft } from '../../lib/drafts'
import { openPage } from '../../lib/pageHistory'
import { call, useResource } from '../shell/api'
import { Btn, LinkBtn, Pill, Sheet } from '../ui/kit'
import { placeOfRun, type RunRow, runDetail, runTitle, tierTag } from './activityView'
import { searchWith, tried, Trouble, useNow } from './parts'

interface RunAnswer {
  run: RunRow | null
  lines: { seq: number; t: 'tool' | 'text'; text: string }[]
  earlier: number
  result: string | null
  waiting: string | null
}

export const RunSheet = ({ id, onChange }: { id: string; onChange: () => unknown }) => {
  const now = useNow(1000)
  const { data, error, reload } = useResource<RunAnswer>(`/activity/run?${new URLSearchParams({ id })}`, 3000)
  const draftKey = `run-message|${id}`
  const [draft, setDraft] = useState(() => draftText(draftKey) ?? '')
  const write = (text: string) => {
    setDraft(text)
    writeDraft(draftKey, text)
  }
  const box = useRef<HTMLDivElement>(null)
  const atEnd = useRef(true)
  const count = data?.lines.length ?? 0
  useEffect(() => {
    if (atEnd.current) box.current?.scrollTo(0, box.current.scrollHeight)
  }, [count])
  useEffect(() => {
    void call('/activity/seen', { id }).then(onChange, () => undefined)
    // Opening it once is what marks it as read.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id])
  const act = useCallback(
    async (work: () => Promise<unknown>, said?: string) => {
      const done = await tried(work, said)
      await Promise.all([reload(), onChange()])
      return done
    },
    [reload, onChange],
  )
  const run = data?.run ?? null
  const busy = run?.state === 'running'
  const tag = run && tierTag(run.tier)
  const send = async () => {
    const text = draft.trim()
    if (!text) return
    if (await act(() => call('/activity/message', { id, text }), busy ? 'Claude gets it when this turn ends' : 'Sent')) write('')
  }
  const takeBack = () =>
    act(async () => {
      const { text } = await call<{ text: string | null }>('/activity/take-back', { id })
      if (text) write([text, draft].filter(Boolean).join('\n\n'))
    })
  return (
    <Sheet title={run ? runTitle(run) : 'Run'} wide onClose={() => openPage(searchWith({ run: null }))}>
      <div className="act-foot">
        {tag && <Pill tone={tag.tone}>{tag.text}</Pill>}
        <span className="sf-muted">{run ? runDetail(run, now) : 'Loading…'}</span>
      </div>
      <Trouble error={error} />
      <div
        ref={box}
        className="act-lines"
        role="log"
        aria-label="Transcript"
        tabIndex={0}
        onScroll={({ currentTarget }) => (atEnd.current = currentTarget.scrollTop + currentTarget.clientHeight > currentTarget.scrollHeight - 30)}
      >
        {data && data.earlier > 0 && <div className="sf-muted">{data.earlier} earlier lines</div>}
        {data?.lines.map((line) => (
          <div key={line.seq} className={line.t}>
            {line.text}
          </div>
        ))}
        {data && count === 0 && <div className="sf-muted">{busy ? 'Claude is starting…' : run?.said || 'Nothing was kept of this run.'}</div>}
        {data?.result && <div className="end">■ {data.result}</div>}
      </div>
      {data?.waiting && (
        <div className="sf-card act-foot">
          <span>
            ○ Your message waits for this turn to end: <q>{data.waiting}</q>
          </span>
          <Btn look="ghost" onClick={takeBack}>
            Take it back
          </Btn>
        </div>
      )}
      {run?.can.message && (
        <div className="act-message">
          <textarea
            rows={1}
            value={draft}
            aria-label="Message this run"
            placeholder="Message this run…"
            onChange={(event) => write(event.target.value)}
            onKeyDown={(event) => {
              if (event.key !== 'Enter' || !(event.metaKey || event.ctrlKey)) return
              event.preventDefault()
              void send()
            }}
          />
          <Btn look="primary" disabled={!draft.trim()} onClick={send}>
            Message
          </Btn>
        </div>
      )}
      {run && (
        <div className="act-foot">
          <span className="sf-muted">{busy ? 'Stop keeps the transcript.' : ''}</span>
          <div className="sf-right">
            <LinkBtn href={run.href}>{placeOfRun(id).type === 'pr' ? 'Open the pull request' : 'Open its page'}</LinkBtn>
            {(run.can.retry || busy) && (
              <Btn disabled={!run.can.retry} title={run.can.retry ? undefined : 'Stop it first'} onClick={() => act(() => call('/activity/retry', { id }))}>
                Retry
              </Btn>
            )}
            {run.can.stop && (
              <Btn look="danger" busyText="Stopping…" onClick={() => act(() => call('/activity/stop', { id }))}>
                Stop
              </Btn>
            )}
          </div>
        </div>
      )}
    </Sheet>
  )
}
