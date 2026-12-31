import { useCallback, useEffect, useRef, useState } from 'react'
import type { Transcript } from '../../api'
import type { StepView } from '../../hub/agentSteps'
import { draftText, writeDraft } from '../../lib/drafts'
import { openPage } from '../../lib/pageHistory'
import { useBtw } from '../../lib/useBtw'
import { BtwPanel } from '../../components/BtwPanel'
import { BTW_TITLE, composerVerbs } from '../../components/composerVerbs'
import { ClaudeText } from '../../components/Markdown'
import { keyHint, keyPressed } from '../../lib/settings'
import { spokenAnswer } from '../runText'
import { call, useResource } from '../shell/api'
import { Btn, LinkBtn, Pill, Sheet } from '../ui/kit'
import { placeOfRun, type RunRow, runDetail, runTitle, tierTag } from './activityView'
import { PlaceLine } from '../ui/ProjectPath'
import { usePlaces } from '../usePlaces'
import { placeOfRunRow } from './runNames'
import { searchWith, tried, Trouble, useNow } from './parts'
import { RunStatusHead } from './RunStatusHead'
import { StopRun } from './StopRun'
import { SessionSheet } from '../session/SessionSheet'
import { useMachines } from '../../lib/machines'
import { DevtestDetails } from './DevtestDetails'

interface RunAnswer {
  run: RunRow | null
  lines: { seq: number; t: 'tool' | 'text'; text: string }[]
  earlier: number
  result: string | null
  waiting: string | null
  steps: StepView[] | null
  lastAt: string | null
  latest: string
  devtest: { result: Record<string, unknown> | null; answer: string } | null
}

// Claude in a session of its own on a machine has no run of the app behind it: its sheet reads the conversation itself.
export const RunSheet = (props: { id: string; onChange: () => unknown; onClose?: () => void }) => (placeOfRun(props.id).type === 'herdr' ? <OwnSession {...props} /> : <AppRun {...props} />)

const OwnSession = ({ id, onChange, onClose }: { id: string; onChange: () => unknown; onClose?: () => void }) => {
  const place = placeOfRun(id)
  const { machines } = useMachines()
  const { data } = useResource<{ runs: RunRow[] }>('/activity', 10_000)
  if (place.type !== 'herdr') return null
  const run = data?.runs.find((candidate) => candidate.id === id)
  return (
    <SessionSheet
      title={run?.on || place.name}
      machine={place.machine}
      machineName={machines.find((machine) => machine.id === place.machine)?.name ?? place.machine}
      name={place.name}
      others={run && !run.href.startsWith('?agents') && <LinkBtn href={run.href}>Open its page</LinkBtn>}
      onChange={onChange}
      onClose={onClose ?? (() => openPage(searchWith({ run: null })))}
    />
  )
}

const AppRun = ({ id, onChange, onClose }: { id: string; onChange: () => unknown; onClose?: () => void }) => {
  const now = useNow(1000)
  const places = usePlaces()
  const { data, error, reload } = useResource<RunAnswer>(`/activity/run?${new URLSearchParams({ id })}`, 3000)
  const draftKey = `run-message|${id}`
  const [draft, setDraft] = useState(() => draftText(draftKey) ?? '')
  const write = (text: string) => {
    setDraft(text)
    writeDraft(draftKey, text)
  }
  const box = useRef<HTMLDivElement>(null)
  const atEnd = useRef(true)
  const [session, setSession] = useState<Transcript | null>(null)
  const showSession = () => tried(async () => setSession(await call<Transcript>(`/activity/session?${new URLSearchParams({ id })}`)))
  const hasSession = ['job', 'pr'].includes(placeOfRun(id).type)
  const count = session ? session.entries.length : (data?.lines.length ?? 0)
  const [showLog, setShowLog] = useState(false)
  const logShown = showLog || session !== null || count === 0
  useEffect(() => {
    if (atEnd.current) box.current?.scrollTo(0, box.current.scrollHeight)
  }, [count, logShown])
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
  const place = placeOfRun(id)
  const job = place.type === 'job' ? place.id : null
  const side = useBtw(job ? { kind: 'job', id: job } : null)
  const latest = useRef(draft)
  latest.current = draft
  const sending = useRef(false)
  // The keys do not go through a button, so this is what keeps a second press from sending twice. What you write meanwhile stays.
  const once = async (work: (text: string) => Promise<unknown>) => {
    if (sending.current || !draft.trim()) return
    sending.current = true
    if ((await work(draft.trim())) && latest.current === draft) write('')
    sending.current = false
  }
  const ask = () => once((text) => side.ask(text))
  const send = () => once((text) => act(() => call('/activity/message', { id, text }), busy ? 'Claude gets it when this answer ends' : 'Sent'))
  const takeBack = () =>
    act(async () => {
      const { text } = await call<{ text: string | null }>('/activity/take-back', { id })
      if (text) write([text, draft].filter(Boolean).join('\n\n'))
    })
  const close = onClose ?? (() => openPage(searchWith({ run: null })))
  const btw = composerVerbs({ ask: job !== null, add: false, send: true, canAdd: false, running: busy })?.buttons.includes('btw') ?? false
  return (
    <Sheet title={run ? runTitle(run) : data?.devtest ? 'Test on demo' : 'What Claude did'} wide onClose={close} actions={
      <>
        {run && <LinkBtn href={run.href}>{placeOfRun(id).type === 'pr' ? 'Open the pull request' : 'Open its page'}</LinkBtn>}
        {run && (run.can.retry || busy) && (
          <Btn disabled={!run.can.retry} title={run.can.retry ? undefined : 'Stop it first'} onClick={() => act(() => call('/activity/retry', { id }))}>
            Try again
          </Btn>
        )}
        {run?.can.stop && <StopRun id={id} onStopped={() => Promise.all([reload(), onChange()])} />}
        <Btn onClick={close}>Done</Btn>
      </>
    }>
      <div className="act-head">
        {tag && <Pill tone={tag.tone}>{tag.text}</Pill>}{' '}
        <span className="sf-muted">{run ? <PlaceLine place={placeOfRunRow(run, places)} title={runTitle(run)}>{runDetail(run, now)}</PlaceLine> : data ? 'ended more than a day ago' : 'Loading…'}</span>
      </div>
      <Trouble error={error} />
      {run && data && <RunStatusHead run={run} steps={data.steps} lastAt={data.lastAt} latest={data.latest} now={now} />}
      {job && data?.devtest && <DevtestDetails jobId={job} result={data.devtest.result} answer={data.devtest.answer} />}
      {count > 0 && !session && (
        <div className="act-foot">
          <Btn look="ghost" aria-expanded={showLog} onClick={() => setShowLog(!showLog)}>
            {showLog ? 'Hide the actions' : `Show the actions (${run?.tools ?? count})`}
          </Btn>
        </div>
      )}
      {logShown && (
      <div
        ref={box}
        className="act-lines"
        role="log"
        aria-label="What Claude did"
        tabIndex={0}
        onScroll={({ currentTarget }) => (atEnd.current = currentTarget.scrollTop + currentTarget.clientHeight > currentTarget.scrollHeight - 30)}
      >
        {session?.missing && <div className="sf-muted">The conversation is not on the machine any more.</div>}
        {session?.entries.map((entry, at) => (
          <div key={at} className={entry.role === 'tool' ? 'tool' : entry.role === 'assistant' ? 'text md' : 'text'}>
            {entry.role === 'user' && <b>You: </b>}
            {entry.role === 'assistant' ? <ClaudeText text={spokenAnswer(entry.text)} /> : entry.text}
          </div>
        ))}
        {!session && data && data.earlier > 0 && <div className="sf-muted">{data.earlier} earlier lines</div>}
        {!session &&
          data?.lines.map((line) => (
          <div key={line.seq} className={line.t === 'text' ? 'text md' : line.t}>
            {line.t === 'text' ? <ClaudeText text={spokenAnswer(line.text)} /> : line.text}
          </div>
        ))}
        {data && count === 0 && <div className="sf-muted">{busy ? 'Claude is starting…' : run?.said || 'Nothing was kept of what Claude did here.'}</div>}
        {data?.result && <div className="end">■ {data.result}</div>}
      </div>
      )}
      {data?.waiting && (
        <div className="sf-card act-foot">
          <span>
            ○ Your message waits for this answer to end: <q>{data.waiting}</q>
          </span>
          <Btn look="ghost" onClick={takeBack}>
            Take it back
          </Btn>
        </div>
      )}
      {job && <BtwPanel btw={side} title="Asked now" about="only an answer; nothing was changed" />}
      {run?.can.message && (
        <div className="act-message">
          <textarea
            rows={1}
            value={draft}
            aria-label="Message Claude"
            placeholder="Message Claude…"
            onChange={(event) => write(event.target.value)}
            onKeyDown={(event) => {
              const go = btw && keyPressed('askNow', event.nativeEvent, 'always') ? ask : keyPressed('send', event.nativeEvent, 'always') ? send : null
              if (!go) return
              event.preventDefault()
              if (draft.trim()) void go()
            }}
          />
          {btw && (
            <Btn disabled={!draft.trim() || side.running} title={`${BTW_TITLE}${keyHint('askNow')}`} onClick={ask}>
              Ask now
            </Btn>
          )}
          <Btn look="primary" disabled={!draft.trim()} title={`${busy ? 'Claude gets it when this answer ends' : 'Send'}${keyHint('send')}`} onClick={send}>
            Send
          </Btn>
        </div>
      )}
      {run && (busy || hasSession) && (
        <div className="act-foot">
          {busy && <span className="sf-muted">What Claude did is kept after Stop.</span>}
          {hasSession && (
            <Btn look="ghost" busyText="Reading…" onClick={() => (session ? setSession(null) : showSession())}>
              {session ? 'Only this answer' : 'The whole conversation'}
            </Btn>
          )}
        </div>
      )}
    </Sheet>
  )
}
