import { useState } from 'react'
import { relayOrchestratorAnswer, runOrchestratorAction, sendOrchestratorHandoff } from '../../api'
import { MarkdownDoc } from '../../components/Markdown'
import type { OrchestratorMessage } from '../../hub/orchestrator'
import { placeLink } from '../shell/routes'
import { Btn, LinkBtn, Mark } from '../ui/kit'
import { type AskButton, leadAsks, type LeadAsk, openAsks } from './leadAsks'

const Ask = ({ ask, go }: { ask: LeadAsk; go: (button: AskButton) => Promise<unknown> }) => {
  const [sure, setSure] = useState<AskButton | null>(null)
  return (
    <section className="sf-ask" aria-label={ask.title}>
      <div>
        <Mark tone={ask.tone} /> <b>{ask.title}</b> <small>· {ask.state}</small>
      </div>
      {ask.text && <div className="sf-ask-text">{ask.text}</div>}
      {ask.code && <pre className="sf-code">{ask.code}</pre>}
      {ask.output && (
        <details open={ask.output.open}>
          <summary>{ask.output.label}</summary>
          <pre className="sf-code">{ask.output.text}</pre>
        </details>
      )}
      {ask.answer && (
        <details>
          <summary>The answer</summary>
          <MarkdownDoc text={ask.answer} />
        </details>
      )}
      {ask.note && <small>{ask.note}</small>}
      <div className="sf-card-actions">
        {ask.href && (
          <LinkBtn look="ghost" href={ask.href} external>
            The thread
          </LinkBtn>
        )}
        {ask.watch && <LinkBtn href={placeLink('activity', { run: `job:${ask.watch}` })}>Watch</LinkBtn>}
        {sure ? (
          <>
            <span>{sure.sure}</span>
            <Btn onClick={() => setSure(null)}>Not yet</Btn>
            <Btn onClick={() => go(sure).then(() => setSure(null))}>Yes, run it</Btn>
          </>
        ) : (
          ask.buttons.map((button) => (
            <Btn key={button.label} look={button.primary ? 'plain' : 'ghost'} disabled={button.disabled} onClick={() => (button.sure ? setSure(button) : go(button))}>
              {button.label}
            </Btn>
          ))
        )}
      </div>
    </section>
  )
}

export const LeadAsks = ({ project, message, busy, act }: { project: string; message: OrchestratorMessage; busy: boolean; act: (work: () => Promise<unknown>) => Promise<unknown> }) => {
  const asks = leadAsks(message, busy)
  const open = openAsks(message)
  if (asks.length === 0) return null
  const go = (ask: LeadAsk) => (button: AskButton) =>
    act(() => (button.do === 'send' ? sendOrchestratorHandoff(project, message.at, ask.index) : button.do === 'relay' ? relayOrchestratorAnswer(project, message.at, ask.index) : runOrchestratorAction(project, message.at, ask.index, button.do === 'skip')))
  return (
    <div className="sf-asks">
      {asks.map((ask) => (
        <Ask key={ask.id} ask={ask} go={go(ask)} />
      ))}
      {open.length > 1 && (
        <div className="sf-card-actions">
          <Btn onClick={() => act(() => Promise.all(open.map((index) => runOrchestratorAction(project, message.at, index))))}>Do all {open.length}</Btn>
        </div>
      )}
    </div>
  )
}
