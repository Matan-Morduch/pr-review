import { useState } from 'react'
import { runWorkStep, updateWork, type WorkView } from '../../api'
import { MarkdownDoc } from '../../components/Markdown'
import { timeAgo } from '../../lib/time'
import type { EvidenceSource } from '../../work/work'
import { Btn, Label, Pill, Sheet } from '../ui/kit'
import { useKept } from './store'
import './reading.css'

const SOURCE: Record<EvidenceSource, string> = { db: 'database', logs: 'logs', code: 'code', sentry: 'Sentry', slack: 'Slack', linear: 'Linear', bot: 'unchecked report', other: 'other' }

const Reply = ({ work, draft, act }: { work: WorkView; draft: string; act: (run: () => Promise<unknown>) => Promise<unknown> }) => {
  const [text, setText] = useKept(`work:${work.id}`, 'alert-reply', draft)
  const [sure, setSure] = useState(false)
  const thread = work.links.some((link) => link.kind === 'slack')
  if (work.replySentAt)
    return (
      <details>
        <summary className="sf-muted">Replied in the thread {timeAgo(work.replySentAt)}</summary>
        {draft}
      </details>
    )
  if (!thread) return null
  const send = () =>
    act(async () => {
      setSure(false)
      if (text !== draft) await updateWork(work.id, { alertReply: text })
      await runWorkStep(work.id, { step: 'reply' })
    })
  return (
    <details>
      <summary className="sf-muted">Reply in the thread · a draft, not sent</summary>
      <textarea rows={4} aria-label="Reply in the thread" value={text} onChange={(event) => setText(event.target.value)} />
      <div className="sf-card-actions">
        <Btn disabled={!text.trim() || work.running} onClick={() => setSure(true)}>
          Send in the thread…
        </Btn>
      </div>
      {sure && (
        <Sheet
          title="Post this in the Slack thread?"
          onClose={() => setSure(false)}
          actions={
            <>
              <Btn onClick={() => setSure(false)}>Not yet</Btn>
              <Btn look="primary" onClick={send}>
                Yes, send it
              </Btn>
            </>
          }
        >
          <span className="sf-muted">Posted as you. The item stays open.</span>
          <div className="sf-card">{text}</div>
        </Sheet>
      )}
    </details>
  )
}

// What an investigation found beyond its one-line answer: what to do, what happened and how Claude knows.
export const AlertFacts = ({ work, act }: { work: WorkView; act: (run: () => Promise<unknown>) => Promise<unknown> }) => {
  const { alert } = work
  if (!alert) return null
  const { actions = [], evidence = [], timeline, cause, checked, notChecked } = alert
  return (
    <section className="sf-card sf-alert" aria-label="What Claude found">
      {actions.length > 0 && (
        <>
          <Label>What to do</Label>
          <ol>
            {actions.map((action) => (
              <li key={action.text}>
                {action.who && <Pill>{action.who}</Pill>} <MarkdownDoc text={action.text} />
              </li>
            ))}
          </ol>
        </>
      )}
      <details>
        <summary className="sf-muted">How Claude knows · what happened{evidence.length === 0 ? ' and the cause' : `, the cause and ${evidence.length} fact${evidence.length === 1 ? '' : 's'}`}</summary>
        {timeline.length > 0 && (
          <>
            <Label>What happened</Label>
            <ol>
              {timeline.map((entry) => (
                <li key={`${entry.at}${entry.text}`}>
                  <span className="sf-muted">{/^\d{4}-\d\d-\d\dT/.test(entry.at) ? timeAgo(entry.at) : entry.at}</span> {entry.text}
                </li>
              ))}
            </ol>
          </>
        )}
        <Label>Cause</Label>
        <MarkdownDoc text={cause || 'Not found.'} />
        {evidence.length > 0 && (
          <>
            <Label>Evidence</Label>
            <ul>
              {evidence.map((entry) => (
                <li key={entry.fact}>
                  <Pill tone={entry.source === 'bot' ? 'you' : undefined}>{SOURCE[entry.source]}</Pill> <MarkdownDoc text={entry.fact} />
                </li>
              ))}
            </ul>
          </>
        )}
        {checked && <p className="sf-muted">Checked: {checked}</p>}
        {notChecked && <p className="sf-muted">Not checked: {notChecked}</p>}
      </details>
      <Reply key={alert.reply} work={work} draft={alert.reply} act={act} />
    </section>
  )
}
