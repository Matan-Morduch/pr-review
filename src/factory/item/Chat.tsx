import { PaneResizer } from '../../lib/PaneResizer'
import { type KeyboardEvent, useEffect, useRef, useState } from 'react'
import { askBtw, orchestratorEventsUrl, requestJob, resetOrchestrator, runOrchestrator, runWorkStep, startFreshLead, stopJob, stopOrchestrator, stopWork, unqueueWork, workEventsUrl } from '../../api'
import { MarkdownDoc } from '../../components/Markdown'
import { BTW_TITLE, composerVerbs } from '../../components/composerVerbs'
import { BUG_TALK, chatOf } from '../../hub/jobs'
import type { JobView, WorkView } from '../../api'
import type { OrchestratorMessage, OrchestratorView } from '../../hub/orchestrator'
import { type BtwEntry, type BtwTarget, btwQuestion } from '../../lib/btw'
import { keyHint, keyPressed } from '../../lib/settings'
import { formatDuration, useElapsed } from '../../lib/duration'
import { timeAgo } from '../../lib/time'
import { useRunStream } from '../../review/useClaudeRun'
import { sharedThread } from '../../work/lead'
import { IDEA_OPENING, STEP_LABEL } from '../../work/work'
import type { SessionHealth } from '../itemTimeline'
import { readable } from '../runText'
import { readableSessionLines } from '../../work/sessionsView'
import { useResource } from '../shell/api'
import { Btn } from '../ui/kit'
import { LeadAsks } from './LeadAsksPanel'
import { firstSentence } from '../../lib/firstSentence'
import type { StackRow } from '../itemTypes'
import { sessionAge } from './sessionAge'
import { sinceThen } from './sinceThen'
import { splitStep } from './chatLines'
import { chatDraft, useKept, useKeptText } from './store'

export interface ItemChat {
  via: 'work' | 'lead' | 'bug' | 'project'
  work: string | null
  project: string | null
  bug: string | null
  machine: string | null
  health: SessionHealth | null
}

interface Line {
  id: string
  me: boolean
  text: string
  at: string
  failed?: boolean
  side?: boolean
  app?: boolean
  asks?: OrchestratorMessage
}

// What the app asked for by itself is not something you said.
const STEPS = new Set(Object.values(STEP_LABEL))

const linesOf = (chat: ItemChat, work: WorkView | null, project: OrchestratorView | null, jobs: JobView[]): Line[] => {
  if (chat.via === 'bug') return chatOf(chat.bug ?? '', jobs).flatMap((turn): Line[] => [{ id: `${turn.id}:q`, me: true, text: turn.question, at: turn.at }, ...(turn.answer === null ? [] : [{ id: `${turn.id}:a`, me: false, text: turn.answer, at: turn.at, failed: turn.state === 'failed' }])])
  const fromApp = new Set((project?.messages ?? []).filter((message) => message.fromApp).map((message) => message.at))
  const asks = new Map((chat.via === 'work' ? [] : (project?.messages ?? [])).filter((message) => message.actions?.length || message.handoffs?.length).map((message) => [message.at, message]))
  return sharedThread(work?.messages ?? [], chat.via === 'work' ? [] : (project?.messages ?? []))
    .map((line, at): Line => ({ id: `${line.at}:${at}`, me: line.role === 'me', text: line.text === IDEA_OPENING && work ? work.notes || work.title : line.text, at: line.at, failed: line.failed, side: line.side, app: line.role === 'me' && line.fromProject && fromApp.has(line.at), asks: line.fromProject && line.role === 'claude' ? asks.get(line.at) : undefined }))
    .flatMap((line) => {
      const split = line.me ? splitStep(line.text, STEPS) : null
      return split ? [{ ...line, id: `${line.id}:step`, text: split.step }, { ...line, text: split.said }] : [line]
    })
}

const titleOf = (chat: ItemChat, ticket: string | null) => (chat.via === 'bug' ? (/^[A-Z][A-Z0-9]*-\d+$/.test(chat.bug ?? '') ? `Claude · session of ${chat.bug}` : 'Claude · answers only, changes nothing') : chat.via === 'work' ? 'Claude' : `Claude · lead of ${ticket ?? chat.project}`)

// The lead of a long project has said a hundred thousand letters; the end is what counts.
const LATEST = 6
// What the header has room for; the tooltip says it in full.
const ROLE = { work: 'Claude', lead: 'Lead', project: 'Lead', bug: 'Claude' } as const


const spoken = (text: string) => readableSessionLines(readable(text))

export const Chat = ({ chat, ticket, work, jobs, wide, setWide, reload, focus, rows, context }: { chat: ItemChat; ticket: string | null; work: WorkView | null; jobs: JobView[]; wide: boolean; setWide: (wide: boolean) => void; reload: () => Promise<void>; focus: number; rows: readonly StackRow[]; context?: string }) => {
  const onProject = chat.via === 'lead' || chat.via === 'project'
  const project = useResource<OrchestratorView>(onProject && chat.project ? `/orchestrator?ticket=${encodeURIComponent(chat.project)}` : null, 5000)
  const [draftKey, draftId] = chatDraft(chat)
  const [draft, setDraft] = useKeptText(draftKey, draftId)
  const [failure, setFailure] = useState<string | null>(null)
  const [asking, setAsking] = useState<string | null>(null)
  const [unfolded, setUnfolded] = useKept(`${chat.via}:${chat.work ?? chat.bug ?? chat.project}`, 'chat-open', '')
  const [whole, setWhole] = useState(false)
  const list = useRef<HTMLOListElement>(null)
  const box = useRef<HTMLTextAreaElement>(null)
  const lines = linesOf(chat, work, project.data, jobs)
  const bugJob = chat.via === 'bug' ? jobs.findLast((job) => (job.state === 'running' || job.state === 'queued') && (job.subject === chat.bug || job.input.bug === chat.bug)) : undefined
  const running = chat.via === 'bug' ? bugJob !== undefined : (work?.running ?? false) || (onProject && project.data?.running === true)
  const run = useRunStream(running && chat.via !== 'bug' ? (work?.running && chat.work ? workEventsUrl(chat.work, false) : chat.project ? orchestratorEventsUrl(chat.project) : null) : null)
  const elapsed = useElapsed(running ? (run?.startedAt ?? bugJob?.startedAt ?? null) : null)
  const doing = run?.events.findLast((event) => event.t === 'tool')?.text ?? ''
  // Only the end: what Claude writes now, not all it wrote in this run.
  const saying = readable(run?.events.findLast((event) => event.t === 'text')?.text ?? '').slice(-1200)
  const target: BtwTarget | null = chat.via === 'bug' ? (jobs.findLast((job) => job.subject === chat.bug && job.sessionId)?.id ? { kind: 'job', id: jobs.findLast((job) => job.subject === chat.bug && job.sessionId)?.id ?? '' } : null) : onProject && chat.project ? { kind: 'orchestrator', ticket: chat.project } : chat.work ? { kind: 'work', id: chat.work } : null
  const side = useResource<{ entries: BtwEntry[] }>(target ? `/btw?${new URLSearchParams(Object.entries(target) as [string, string][])}` : null, 5000)
  const all = [...lines, ...(side.data?.entries ?? []).flatMap((entry): Line[] => [{ id: `${entry.id}:q`, me: true, text: entry.question, at: entry.at, side: true }, ...(entry.status === 'running' ? [] : [{ id: `${entry.id}:a`, me: false, text: entry.answer, at: entry.at, side: true, failed: entry.status === 'error' }])])].sort((left, right) => left.at.localeCompare(right.at))
  useEffect(() => {
    // Never scrollIntoView: on a phone that moves the whole page away from its top.
    list.current?.scrollTo(0, list.current.scrollHeight)
  }, [all.length, running, saying.length])
  useEffect(() => {
    if (focus === 0) return
    setUnfolded('yes')
    window.setTimeout(() => box.current?.focus(), 0)
    // Only a new request for the focus counts.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus])
  const guarded = async (work: () => Promise<unknown>) => {
    setFailure(null)
    try {
      await work()
      await Promise.all([reload(), project.reload(), side.reload()])
    } catch (error) {
      setFailure(error instanceof Error ? error.message : String(error))
    }
  }
  const latest = useRef(draft)
  latest.current = draft
  const sending = useRef(false)
  // The keys do not go through a button, so this is what keeps a second press from sending twice. What you write meanwhile stays.
  const written = async (send: () => Promise<unknown>) => {
    if (sending.current) return
    sending.current = true
    const sent = draft
    await guarded(() => send().then(() => latest.current === sent && setDraft('')))
    sending.current = false
  }
  const send = () => {
    const aside = btwQuestion(draft.trim())
    if (aside && target) return written(() => askBtw(target, aside))
    return written(() => {
      if (chat.via === 'bug' && chat.project && chat.bug) return requestJob(chat.project, { kind: 'chat', subject: context ? BUG_TALK : chat.bug, input: { bug: chat.bug, message: draft.trim(), ...(context ? { context } : {}) } })
      if (onProject && chat.project) return runOrchestrator(chat.project, draft.trim(), running)
      return runWorkStep(chat.work ?? '', { step: 'ask', text: draft.trim(), queue: true })
    })
  }
  const ask = async () => {
    if (!target) return
    setAsking(draft)
    await written(() => askBtw(target, draft.trim()))
    setAsking(null)
  }
  // What you wrote comes back to the box, so it can be changed and sent again.
  const stopBug = async () => {
    if (!bugJob) return
    await stopJob(chat.project ?? '', bugJob.id)
    if (bugJob.kind === 'chat' && !draft.trim()) setDraft(bugJob.input.message ?? '')
  }
  const stop = () => (bugJob ? stopBug() : work?.running && chat.work ? stopWork(chat.work, false) : stopOrchestrator(chat.project ?? ''))
  // The lead's queue is the work item's own, so both answers can hold the same message.
  const waiting = [...new Map([...(work?.queued ?? []), ...(project.data?.queued ?? [])].map((message) => [message.at, message])).values()]
  const btw = composerVerbs({ ask: target !== null, add: false, send: true, canAdd: false, running })?.buttons.includes('btw') ?? false
  const onKey = (event: KeyboardEvent) => {
    const go = keyPressed('askNow', event.nativeEvent, 'always') && btw ? ask : keyPressed('send', event.nativeEvent, 'always') ? send : null
    if (!go) return
    event.preventDefault()
    if (draft.trim()) void go()
  }
  const health = chat.health
  const place = [chat.machine, health?.percent != null ? `context ${health.percent}%` : '', health ? sessionAge(health.since) : ''].filter(Boolean)
  const shown = whole ? all : all.slice(-LATEST)
  const last = all.at(-1)
  // You asked to read it, so the last message comes into view. Nothing else moves the page.
  const openOnPhone = () => {
    setUnfolded('yes')
    window.setTimeout(() => list.current?.lastElementChild?.scrollIntoView({ block: 'start' }), 50)
  }
  const canRefresh = chat.via === 'lead' && chat.work !== null
  return (
    <aside className={unfolded ? 'sf-chat' : 'sf-chat folded'} aria-label="Chat with Claude">
      {!wide && <PaneResizer pane="chat" />}
      <header>
        <span className="sf-chat-who" title={[titleOf(chat, ticket), ...place].join(' · ')}>
          {[ROLE[chat.via], ...place].join(' · ')}
        </span>
        {chat.via === 'project' && lines.length > 0 && !running && (
          <Btn look="ghost" title="Forgets this conversation. The next message starts a new session." onClick={() => guarded(() => resetOrchestrator(chat.project ?? ''))}>
            New conversation
          </Btn>
        )}
        <button type="button" className="sf-btn ghost sf-chat-wide" aria-pressed={wide} onClick={() => setWide(!wide)}>
          {wide ? 'Shrink' : 'Expand'}
        </button>
        <button type="button" className="sf-btn sf-chat-fold" aria-expanded={Boolean(unfolded)} onClick={unfolded ? () => setUnfolded('') : openOnPhone}>
          {unfolded ? 'Hide' : 'Open the conversation'}
        </button>
      </header>
      {health?.full && canRefresh && (
        <div className="sf-chat-note">
          <span>This session is {health.percent}% full.</span>
          <Btn onClick={() => guarded(() => startFreshLead(chat.work ?? ''))}>Start a fresh lead</Btn>
        </div>
      )}
      <ol ref={list} aria-label="Conversation">
        {all.length === 0 && !running && <li className="sf-muted">Nothing said yet. Claude knows this item: ask, or say what to do.</li>}
        {all.length > LATEST && (
          <li className="sf-step">
            <button type="button" className="sf-btn ghost" onClick={() => setWhole(!whole)}>
              {whole ? 'Show only the latest' : `Show ${all.length - LATEST} earlier messages`}
            </button>
          </li>
        )}
        {shown.map((line) => (
          <li key={line.id} className={[line.me && !line.app ? (STEPS.has(line.text) ? 'sf-step' : 'me') : '', line.failed ? 'failed' : ''].filter(Boolean).join(' ')} title={timeAgo(line.at)}>
            {line.side && <small>side question · </small>}
            {line.app && <small>the app · </small>}
            {line.me && !line.app ? line.text : <MarkdownDoc text={spoken(line.text)} />}
            {!line.me && sinceThen(line.text, line.at, rows) && <p className="sf-chat-since">{sinceThen(line.text, line.at, rows)}</p>}
            {!line.me && <small className="sf-muted">{timeAgo(line.at)}</small>}
            {line.asks && chat.project && <LeadAsks project={chat.project} message={line.asks} busy={running} act={guarded} />}
          </li>
        ))}
        {waiting.map((message) => (
          <li key={message.at} className="me">
            {message.text} <small>· waits for its turn</small>{' '}
            {chat.work && (
              <Btn look="ghost" title="Takes it back: Claude never gets it" onClick={() => guarded(() => unqueueWork(chat.work ?? '', message.at))}>
                Delete
              </Btn>
            )}
          </li>
        ))}
        {asking && <li className="me">{asking}</li>}
        {running && (
          <li>
            <span className="sf-spin" aria-hidden /> <span className="sf-muted">{[elapsed > 0 && formatDuration(elapsed), bugJob ? bugJob.summary : doing.slice(0, 160) || 'Working…'].filter(Boolean).join(' · ')}</span>{' '}
            <Btn look="ghost" onClick={() => guarded(stop)}>
              Stop
            </Btn>
            {saying && <MarkdownDoc text={saying} />}
          </li>
        )}
      </ol>
      {failure && (
        <div className="sf-chat-note" role="alert">
          {failure}
        </div>
      )}
      <form
        onSubmit={(event) => {
          event.preventDefault()
        }}
      >
        <textarea ref={box} value={draft} onChange={(event) => setDraft(event.target.value)} aria-label="Message" placeholder={chat.via === 'lead' || chat.via === 'project' ? 'Message the lead…' : 'Message Claude…'} onKeyDown={onKey} />
        <div className="sf-card-actions">
          {btw && (
            <Btn disabled={!draft.trim()} title={`${BTW_TITLE}${keyHint('askNow')}`} onClick={ask}>
              Btw
            </Btn>
          )}
          <Btn disabled={!draft.trim()} title={`Send${keyHint('send')}`} onClick={send}>
            Send
          </Btn>
        </div>
      </form>
      {last && (
        <div className="sf-chat-last sf-row-detail">
          {last.me ? 'You: ' : ''}
          {firstSentence(spoken(last.text))} · {timeAgo(last.at)}
        </div>
      )}
    </aside>
  )
}

