import { ChevronDownIcon, ChevronRightIcon, ScreenFullIcon, ScreenNormalIcon } from '@primer/octicons-react'
import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react'
import { CollapseProvider, useCollapse, useCollapsed } from '../components/Collapse'
import { keyHint, keyLabel, keyPressed, keysOf } from '../lib/settings'
import { fetchImprove, IMPROVE_EVENTS_URL, markImproveNotes, resetImprove, runImprove, stopImprove } from '../api'
import { FindBar } from '../components/FindBar'
import { ClaudeText } from '../components/Markdown'
import { formatDuration, useElapsed } from '../lib/duration'
import { timeAgo } from '../lib/time'
import { useRunStream } from '../review/useClaudeRun'
import { Drawer, HubTopBar } from './Chrome'
import { FutureIdeasPanel } from '../work/FutureIdeasPanel'
import { prLink } from './hub'
import { type HubToolNote, IMPROVE_LINK, type ImproveMessage, type ImproveView, newNotes, noteKey, notesByPr, notesSummary, reviewedNotes, splitNotes } from './improve'

const oneLine = (text: string) => text.replace(/[#*`>_]/g, '').replace(/\s+/g, ' ').trim()

const Fold = ({ collapsed, onToggle, what }: { collapsed: boolean; onToggle: () => void; what: string }) => (
  <button className="icon-button improve-fold" onClick={onToggle} aria-expanded={!collapsed} aria-label={collapsed ? `Show ${what}` : `Hide ${what}`} title={collapsed ? `Show ${what}` : `Hide ${what}`}>
    {collapsed ? <ChevronRightIcon size={14} /> : <ChevronDownIcon size={14} />}
  </button>
)

const FoldAll = ({ ids }: { ids: string[] }) => {
  const { isCollapsed, setAll } = useCollapse()
  const anyOpen = ids.some((id) => !isCollapsed(id, false))
  if (ids.length === 0) return null
  return (
    <button className="link-button" onClick={() => setAll(anyOpen)}>
      {anyOpen ? 'Collapse all' : 'Expand all'}
    </button>
  )
}

const groupFoldId = (pr: string) => `improve-pr:${pr}`
const noteFoldId = (pr: string, id: number | string) => `improve-note:${pr}:${id}`
const messageFoldId = (message: ImproveMessage) => `improve-message:${message.role}:${message.at}`

type MoveNotes = (keys: string[], toHistory: boolean) => void

const HISTORY_FOLD = 'improve-history'

const NoteRow = ({ pr, note, isNew, inHistory, onMove }: { pr: string; note: HubToolNote; isNew: boolean; inHistory: boolean; onMove: MoveNotes }) => {
  const [collapsed, toggle] = useCollapsed(noteFoldId(pr, note.id), false)
  return (
    <div className="improve-note">
      <div className="improve-note-head muted">
        <Fold collapsed={collapsed} onToggle={toggle} what="this note" />
        <span className="improve-note-where">
          Cycle {note.cycle} · step {note.step} of {note.of}: {note.sectionTitle}
        </span>
        {isNew && <span className="improve-new">new</span>}
        <span className="improve-note-when">{timeAgo(note.createdAt)}</span>
        <button
          className="link-button improve-move"
          onClick={() => onMove([noteKey(note)], !inHistory)}
          title={inHistory ? 'Back to Notes: the next feedback review reads it again' : 'Handled: move to History, the next feedback review skips it'}
        >
          {inHistory ? 'Back to notes' : 'Done'}
        </button>
      </div>
      {collapsed ? <div className="improve-preview muted">{oneLine(note.text)}</div> : <div className="improve-note-text">{note.text}</div>}
    </div>
  )
}

const NoteGroup = ({ pr, notes, freshKeys, inHistory, onMove }: { pr: string; notes: HubToolNote[]; freshKeys: Set<string>; inHistory: boolean; onMove: MoveNotes }) => {
  const [collapsed, toggle] = useCollapsed(inHistory ? `improve-history-pr:${pr}` : groupFoldId(pr), false)
  const fresh = notes.filter((note) => freshKeys.has(`${pr}:${note.id}`)).length
  return (
    <div className="improve-group">
      <div className="improve-group-head">
        <Fold collapsed={collapsed} onToggle={toggle} what={`the notes of ${pr}`} />
        <a className="hub-code" href={prLink(prOf(pr))}>
          {pr}
        </a>
        <span className="file-spacer" />
        {fresh > 0 && <span className="improve-new">{fresh} new</span>}
        <span className="muted">
          {notes.length} note{notes.length === 1 ? '' : 's'}
        </span>
      </div>
      {!collapsed &&
        notes.map((note) => <NoteRow key={note.id} pr={pr} note={note} isNew={freshKeys.has(`${pr}:${note.id}`)} inHistory={inHistory} onMove={onMove} />)}
    </div>
  )
}

const NoteHistory = ({ notes, onMove }: { notes: HubToolNote[]; onMove: MoveNotes }) => {
  const [collapsed, toggle] = useCollapsed(HISTORY_FOLD, true)
  if (notes.length === 0) return null
  return (
    <div className="improve-history">
      <div className="improve-history-head">
        <Fold collapsed={collapsed} onToggle={toggle} what="the history" />
        <h3>History ({notes.length})</h3>
        <span className="muted">handled, not sent to the feedback review</span>
      </div>
      {!collapsed && notesByPr(notes).map(([pr, group]) => <NoteGroup key={pr} pr={pr} notes={group} freshKeys={new Set()} inHistory onMove={onMove} />)}
    </div>
  )
}

const MessageCard = ({ message, onFull }: { message: ImproveMessage; onFull: () => void }) => {
  const [collapsed, toggle] = useCollapsed(messageFoldId(message), false)
  return (
    <div className={`improve-message improve-message-${message.role}${message.failed ? ' improve-message-failed' : ''}`}>
      <div className="improve-message-who muted">
        <Fold collapsed={collapsed} onToggle={toggle} what="this message" />
        <span>
          {message.role === 'me' ? 'You' : message.failed ? 'Claude · failed' : 'Claude'} · {timeAgo(message.at)}
        </span>
        <span className="file-spacer" />
        {message.role === 'claude' && (
          <button className="icon-button" onClick={onFull} title={`Full screen: only this answer${keyHint('fullScreen', 'fullScreenAlt')}`} aria-label="Full screen">
            <ScreenFullIcon size={14} />
          </button>
        )}
      </div>
      {collapsed ? (
        <div className="improve-preview muted">{oneLine(message.text)}</div>
      ) : message.role === 'claude' ? (
        <ClaudeText text={message.text} />
      ) : (
        <div className="improve-note-text">{message.text}</div>
      )}
    </div>
  )
}

const FullAnswer = ({ text, onClose, children }: { text: string; onClose: () => void; children?: ReactNode }) => (
  <div className="console-full improve-full" role="dialog" aria-label="Claude answer in full screen">
    <header className="console-full-head">
      <strong>Claude</strong>
      {children}
      <span className="file-spacer" />
      <button className="icon-button" onClick={onClose} title={`Leave full screen${keyHint('leaveFullScreen', 'fullScreen', 'fullScreenAlt')}`} aria-label="Leave full screen">
        <ScreenNormalIcon size={16} />
      </button>
    </header>
    <div className="console-full-body">
      <ClaudeText text={text} />
    </div>
  </div>
)

const prOf = (ref: string) => {
  const [repo, number] = ref.split('#')
  return { repo, number: Number(number) }
}

const useImprove = () => {
  const [view, setView] = useState<ImproveView | null>(null)
  const [error, setError] = useState<string | null>(null)
  const act = useCallback(async (work: () => Promise<ImproveView>) => {
    try {
      setView(await work())
      setError(null)
      return true
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure))
      return false
    }
  }, [])
  useEffect(() => {
    void act(fetchImprove)
  }, [act])
  return { view, error, act }
}

export const ImproveSection = () => {
  const { view, error } = useImprove()
  const latest = view ? [...splitNotes(view.notes, view.handled).open].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 3) : []
  return (
    <section className="improve-card" aria-label="Improving the tool">
      <div className="improve-card-head">
        <h2>Improving the tool</h2>
        <span className="muted">{view ? notesSummary(view.notes, view.lastReviewAt, view.handled) : error ? `Could not load: ${error}` : 'Loading…'}</span>
        <span className="file-spacer" />
        <a className="btn" href={IMPROVE_LINK}>
          {view?.running ? 'Claude is reviewing…' : 'Open notes and feedback review'}
        </a>
      </div>
      {view && view.notes.length === 0 && (
        <p className="muted">While reviewing a PR, write under a step in “Notes for improving the tool”. They are collected here from every PR.</p>
      )}
      {latest.map((note) => (
        <a className="improve-card-note" key={`${note.pr}:${note.id}`} href={prLink(prOf(note.pr))}>
          <span className="hub-code">#{prOf(note.pr).number}</span>
          <span className="improve-card-text">{note.text.replace(/\s+/g, ' ')}</span>
          <span className="muted">{timeAgo(note.createdAt)}</span>
        </a>
      ))}
    </section>
  )
}

export const ImprovePage = () => {
  const { view, error, act } = useImprove()
  const run = useRunStream(IMPROVE_EVENTS_URL)
  const [draft, setDraft] = useState('')
  const end = useRef<HTMLDivElement>(null)
  const [fullAt, setFullAt] = useState<string | null>(null)
  const [tab, setTab] = useState<'review' | 'ideas'>(() => (new URLSearchParams(window.location.search).get('tab') === 'ideas' ? 'ideas' : 'review'))
  const chooseTab = (next: 'review' | 'ideas') => {
    setTab(next)
    const params = new URLSearchParams(window.location.search)
    if (next === 'ideas') params.set('tab', 'ideas')
    else params.delete('tab')
    window.history.replaceState(window.history.state, '', `?${params.toString()}`)
  }
  const running = run?.status === 'running'
  const elapsed = useElapsed(running ? (run?.startedAt ?? null) : null)
  const runState = run ? `${run.id}:${run.status}` : null
  useEffect(() => {
    document.title = 'Improving the tool — PR Review'
  }, [])
  useEffect(() => {
    if (runState) void act(fetchImprove)
  }, [runState, act])
  const liveText = running ? run.events.filter((event) => event.t === 'text').map((event) => event.text).join('\n\n') : ''
  const liveTool = running ? run.events.filter((event) => event.t === 'tool').slice(-1)[0]?.text : undefined
  const messageCount = view?.messages.length ?? 0
  useEffect(() => {
    if (messageCount > 0 || running) end.current?.scrollIntoView({ block: 'end' })
  }, [messageCount, running, liveText.length])
  const { open, history } = splitNotes(view?.notes ?? [], view?.handled ?? {})
  const fresh = newNotes(open, view?.lastReviewAt ?? null)
  const freshKeys = new Set(fresh.map((note) => `${note.pr}:${note.id}`))
  const reviewed = reviewedNotes(open, view?.lastReviewAt ?? null)
  const move: MoveNotes = (keys, toHistory) => void act(() => markImproveNotes(keys, toHistory))
  const started = (view?.messages.length ?? 0) > 0
  const claudeMessages = (view?.messages ?? []).filter((message) => message.role === 'claude')
  const fullMessage = claudeMessages.find((message) => message.at === fullAt) ?? null
  const lastClaudeAt = claudeMessages[claudeMessages.length - 1]?.at ?? null
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (document.querySelector('.menu-backdrop, .dialog-backdrop')) return
      const toggles = keyPressed('fullScreen', event) || keyPressed('fullScreenAlt', event)
      if (fullAt !== null && (toggles || keyPressed('leaveFullScreen', event) || event.key === 'Escape')) {
        event.preventDefault()
        setFullAt(null)
      } else if (fullAt === null && toggles && lastClaudeAt) {
        event.preventDefault()
        setFullAt(lastClaudeAt)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [fullAt, lastClaudeAt])
  const send = async () => {
    const text = draft.trim()
    if (!text || running) return
    if (await act(() => runImprove(text))) setDraft('')
  }
  return (
    <div className="app">
      <HubTopBar crumbs={[{ label: 'Hub', href: '?' }, { label: 'Improving the tool' }]} />
      <Drawer current={{}} />
      <main className="hub-page improve-page">
        <div className="hub-head">
          <h1>Improving the tool</h1>
          <span className="muted">{view ? notesSummary(view.notes, view.lastReviewAt, view.handled) : ''}</span>
        </div>
        <p className="muted hub-lead">
          Every note you wrote under a step in “Notes for improving the tool”, from all PRs. The feedback review sends the notes that are not in History to
          Claude on this Mac, inside the tool’s own repo, together with how each review session went and the tool’s current rules. It answers with ideas
          and changes nothing until you tell it to implement something. Once a note is dealt with, move it to History.
        </p>
        <div className="wk-switch improve-tabs" role="tablist" aria-label="Improve the tool">
          <button role="tab" aria-selected={tab === 'review'} className={tab === 'review' ? 'wk-switch-on' : ''} onClick={() => chooseTab('review')}>
            Notes and feedback review
          </button>
          <button role="tab" aria-selected={tab === 'ideas'} className={tab === 'ideas' ? 'wk-switch-on' : ''} onClick={() => chooseTab('ideas')}>
            Future ideas
          </button>
        </div>
        {tab === 'ideas' && <FutureIdeasPanel />}
        {tab === 'review' && error && <div className="banner banner-error">{error}</div>}
        {tab === 'review' && !view && !error && <div className="empty">Loading…</div>}
        {tab === 'review' && view && (
          <div className="improve-layout">
            <CollapseProvider scope="improve-notes">
            <section className="improve-notes" aria-label="Tool notes">
              <div className="improve-chat-head">
                <h2>Notes ({open.length})</h2>
                <span className="file-spacer" />
                {reviewed.length > 0 && !running && (
                  <button
                    className="btn"
                    onClick={() => move(reviewed.map(noteKey), true)}
                    title="Every note the last feedback review already read goes to History; the next review skips them"
                  >
                    Move reviewed to history ({reviewed.length})
                  </button>
                )}
                <FoldAll ids={notesByPr(open).map(([pr]) => groupFoldId(pr))} />
              </div>
              {open.length === 0 && (
                <p className="muted">{history.length === 0 ? 'None yet. Write one under a step while reviewing a PR.' : 'No new notes. Everything so far is in History.'}</p>
              )}
              <div className="improve-scroll">
                {notesByPr(open).map(([pr, notes]) => (
                  <NoteGroup key={pr} pr={pr} notes={notes} freshKeys={freshKeys} inHistory={false} onMove={move} />
                ))}
                <NoteHistory notes={history} onMove={move} />
              </div>
            </section>
            </CollapseProvider>
            <CollapseProvider scope="improve-chat">
            <section className="improve-chat" aria-label="Feedback review">
              <div className="improve-chat-head">
                <h2>Feedback review</h2>
                <span className="file-spacer" />
                <FoldAll ids={view.messages.map(messageFoldId)} />
                {started && !running && (
                  <button className="btn" onClick={() => void act(resetImprove)} title="Forget this conversation and start a new one with the next review">
                    New conversation
                  </button>
                )}
                {running ? (
                  <button className="btn" onClick={() => void act(stopImprove)}>
                    Stop
                  </button>
                ) : (
                  <button className="btn btn-primary" onClick={() => void act(() => runImprove(null))} disabled={open.length === 0} title={open.length === 0 ? 'No new notes to review' : undefined}>
                    {started ? 'Run feedback review again' : 'Run feedback review'}
                  </button>
                )}
              </div>
              {!started && !running && (
                <p className="muted">
                  Nothing yet. “Run feedback review” opens a conversation with Claude about {open.length} note{open.length === 1 ? '' : 's'}. After
                  the answer you can keep asking below.
                </p>
              )}
              <div className="improve-messages">
                {view.messages.map((message, position) => (
                  <MessageCard key={position} message={message} onFull={() => setFullAt(message.at)} />
                ))}
                {running && (
                  <div className="improve-message improve-message-claude">
                    <div className="improve-message-who muted">
                      <span className="spinner" />
                      Claude is working · {formatDuration(elapsed)}
                      {liveTool ? ` · ${liveTool}` : ''}
                    </div>
                    {liveText && <ClaudeText text={liveText} />}
                  </div>
                )}
                <div ref={end} />
              </div>
              {started && (
                <form
                  className="improve-input"
                  onSubmit={(event) => {
                    event.preventDefault()
                    void send()
                  }}
                >
                  <textarea
                    value={draft}
                    onChange={(event) => setDraft(event.target.value)}
                    onKeyDown={(event) => {
                      if (keyPressed('send', event.nativeEvent, 'always')) void send()
                    }}
                    placeholder={`Ask a follow-up, or push back on an idea${keysOf('send') ? ` (${keyLabel('send')} to send)` : ''}`}
                    rows={3}
                  />
                  <button className="btn btn-primary" type="submit" disabled={running || !draft.trim()}>
                    Send
                  </button>
                </form>
              )}
            </section>
            </CollapseProvider>
          </div>
        )}
      </main>
      {fullMessage && (
        <FullAnswer text={fullMessage.text} onClose={() => setFullAt(null)}>
          <span className="muted improve-full-when">· {timeAgo(fullMessage.at)}</span>
        </FullAnswer>
      )}
      <FindBar />
    </div>
  )
}
