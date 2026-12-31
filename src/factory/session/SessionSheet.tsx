import { type ReactNode, useCallback, useState } from 'react'
import { ClaudeText } from '../../components/Markdown'
import type { Look, SessionAsk, TerminalQuestion } from '../../hub/terminals'
import { useTopic } from '../../lib/stream/useTopic'
import { closeDraft, draftText, writeDraft } from '../../lib/drafts'
import { agoText } from '../activity/activityView'
import { call } from '../shell/api'
import { Btn, Loading, Problem, Sheet, showToast } from '../ui/kit'
import { nothingSaid, Question, type Said, wordsOf } from './Questions'
import { ScreenAsk } from './ScreenAsk'
import { foldedText } from './foldedText'
import './sessionSheet.css'

interface Props {
  title: string
  // The id of the machine, and the name you see.
  machine: string
  machineName: string
  name: string
  detail?: ReactNode
  // The question as the page knew it already, so it shows at once.
  known?: { id: string; questions: TerminalQuestion[] } | null
  // More ways on, such as asking Claude on the project.
  others?: ReactNode
  // What stands there once the conversation is closed.
  closed?: { text: string; action: ReactNode }
  onClose: () => void
  onChange?: () => unknown
}

const LastWords = ({ text }: { text: string }) => {
  const [whole, setWhole] = useState(false)
  const { shown, isFolded } = foldedText(text)
  return (
    <section className="ss-said" aria-label="What Claude said last">
      <ClaudeText text={whole ? text : shown} />
      {isFolded && (
        <Btn look="ghost" aria-expanded={whole} onClick={() => setWhole(!whole)}>
          {whole ? 'Show less' : 'Show all of it'}
        </Btn>
      )}
    </section>
  )
}

// One conversation of Claude in a session of its own: what it said, what it asks, and a box that writes to this very conversation.
export const SessionSheet = ({ title, machine, machineName, name, detail, known, others, closed, onClose, onChange }: Props) => {
  const [look, setLook] = useState<Look | null>(null)
  const [trouble, setTrouble] = useState<string | null>(null)
  const [asked, setAsked] = useState<SessionAsk | null>(known ? { ...known, tabs: [] } : null)
  const [said, setSaid] = useState<Said[]>(() => nothingSaid(known?.questions ?? []))
  const draftKey = `session|${machine}|${name}`
  const [own, setOwn] = useState(() => draftText(draftKey) ?? '')
  const write = (text: string) => {
    setOwn(text)
    if (text) writeDraft(draftKey, text)
    else closeDraft(draftKey)
  }
  const read = useCallback(async (isRefused = false) => {
    try {
      const next = await call<Look>(`/terminal?${new URLSearchParams({ machine, name })}`)
      setLook(next)
      const ask = next.state === 'asks' ? next.ask : null
      // The same question keeps your half-written answer.
      setAsked((before) => {
        if (before?.id === ask?.id || (!isRefused && before && ask && ask.tabs.length > 0 && ask.tabs.length === before.questions.length)) return before
        setSaid(nothingSaid(ask?.questions ?? []))
        return ask
      })
    } catch (failure) {
      setTrouble(failure instanceof Error ? failure.message : String(failure))
    }
  }, [machine, name])
  // Its machine is asked again whenever the server saw its sessions change, so a question shows here by itself.
  const readAgain = useCallback(() => read(), [read])
  useTopic(['herdr'], readAgain)
  const isWorking = look?.state === 'working' || look?.state === 'unknown'
  // A refusal says why and shows how the conversation stands now; what you wrote stays.
  const send = async (act: string, body: Record<string, unknown>, done: string) => {
    setTrouble(null)
    try {
      await call(`/terminal/${act}`, { machine, name, ...body })
    } catch (failure) {
      setTrouble(failure instanceof Error ? failure.message : String(failure))
      return read(true)
    }
    showToast(done)
    write('')
    await onChange?.()
    onClose()
  }
  const stop = async () => {
    setTrouble(null)
    await call('/activity/stop', { id: `herdr:${machine}:${name}` }).catch((failure: unknown) => setTrouble(failure instanceof Error ? failure.message : String(failure)))
    await Promise.all([read(), onChange?.()])
  }
  const words = said.map(wordsOf)
  const showAll = async () => {
    setTrouble(null)
    try {
      const next = await call<Look>('/terminal/questions', { machine, name })
      setLook(next)
      const ask = next.state === 'asks' ? next.ask : null
      setAsked(ask)
      setSaid(nothingSaid(ask?.questions ?? []))
    } catch (failure) {
      setTrouble(failure instanceof Error ? failure.message : String(failure))
    }
  }
  const isPart = (asked?.tabs.length ?? 0) > 0
  const screen = look?.state === 'asks' ? look.screen : null
  const isStopped = look?.state === 'stopped'
  const isClosed = look?.state === 'closed'
  const canWrite = isStopped || screen?.takesText === true
  const talk = look && look.state !== 'closed' ? look : null
  const got = `Claude got your ${asked || screen ? 'answer' : 'message'}`
  return (
    <Sheet
      title={title}
      wide
      focusField={false}
      onClose={onClose}
      actions={
        <>
          {!isClosed && others}
          <Btn onClick={onClose}>Close</Btn>
          {isWorking && look.state === 'working' && (
            <Btn busyText="Stopping…" title="What Claude did stays, and you can write to it afterwards" onClick={stop}>
              Stop
            </Btn>
          )}
          {isClosed && closed?.action}
          {isPart && (
            <Btn look="primary" title="Reads them from the machine. Nothing is answered yet." busyText="Reading…" onClick={showAll}>
              {`Show all ${asked?.tabs.length} questions`}
            </Btn>
          )}
          {asked && !isPart && (
            <Btn look="primary" title="Claude gets it as your message and goes on" disabled={words.some((entry) => !entry)} busyText="Sending…" onClick={() => send('answer', { ask: asked.id, answers: words }, got)}>
              Send to Claude
            </Btn>
          )}
          {screen?.kind === 'question' && (
            <Btn look="primary" title="Claude gets it as your message and goes on" disabled={!own.trim()} busyText="Sending…" onClick={() => send('answer', { ask: screen.id, text: own }, got)}>
              Send to Claude
            </Btn>
          )}
          {screen?.kind === 'permission' && screen.takesText && (
            <Btn title="Claude does not do what it asked for, and gets your words" disabled={!own.trim()} busyText="Sending…" onClick={() => send('refuse', { screen: screen.id, text: own }, got)}>
              Say no and send this
            </Btn>
          )}
          {isStopped && (
            <Btn look="primary" title={`It goes to this very conversation on ${machineName}`} busyText="Sending…" onClick={() => send('say', { stamp: look.stamp, text: own }, got)}>
              {own.trim() ? 'Send and go on' : 'Go on'}
            </Btn>
          )}
        </>
      }
    >
      {detail && <p className="sf-muted">{detail}</p>}
      <Problem>{trouble}</Problem>
      {!look && !trouble && !asked && <Loading>{`Reading the conversation on ${machineName}…`}</Loading>}
      {isClosed && <p>{closed?.text ?? 'This conversation is closed. Nothing can be sent to it any more.'}</p>}
      {talk?.said && !asked && <LastWords key={talk.stamp} text={talk.said} />}
      {talk && !talk.said && !asked && !screen && <p className="sf-muted">Claude did not say anything here yet.</p>}
      {talk && !asked && !screen && (talk.did || talk.title) && (
        <p className="ss-did">
          {talk.title && <span>{`Working on: ${talk.title}`}</span>}
          {talk.did && <span>{`Did last: ${talk.did}`}</span>}
          {talk.lastAt && <span>{`${isWorking ? 'Working now, last sign' : 'Last sign'} ${agoText(talk.lastAt, Date.now())}`}</span>}
        </p>
      )}
      {isPart && <p>{`Claude asks ${asked?.tabs.length} questions at once: ${asked?.tabs.join(', ')}.`}</p>}
      {!isPart && asked?.questions.map((entry, position) => <Question key={entry.question} entry={entry} name={`${name}-${position}`} said={said[position]} change={(next) => setSaid(said.map((other, index) => (index === position ? next : other)))} />)}
      {screen && <ScreenAsk screen={screen} choose={(choice) => send('choose', { screen: screen.id, choice, label: screen.choices[choice], about: screen.about }, got)} />}
      {look?.state === 'asks' && !asked && !screen && <p>The question could not be read. Close this and open it again.</p>}
      {canWrite && (
        <textarea
          className="ss-own"
          rows={3}
          value={own}
          aria-label={screen?.kind === 'question' ? 'Your answer' : 'Your message to Claude'}
          placeholder={screen ? (screen.kind === 'question' ? 'Your answer' : 'Or write what Claude should do instead') : 'Write to Claude, or leave it empty to let it go on'}
          onChange={(event) => write(event.target.value)}
        />
      )}
    </Sheet>
  )
}
