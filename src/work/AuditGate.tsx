import { useEffect, useState } from 'react'
import { updateWork, type WorkView } from '../api'
import { ActionButton } from '../components/ActionButton'
import './auditGate.css'
import { openAudits } from './buildGate'
import { readText, saveText, WORK_ANSWERS } from './localText'
import { NeedsYou } from './NeedsYou'
import type { Audit, StepName } from './work'

type Act = (work: () => Promise<WorkView>) => Promise<boolean>

const AuditRow = ({ item, audit, act }: { item: WorkView; audit: Audit; act: Act }) => {
  const key = `${item.id}:audit:${audit.name}`
  const [text, setText] = useState(() => readText(window.localStorage, WORK_ANSWERS, key) || audit.answer || '')
  const [changing, setChanging] = useState(false)
  useEffect(() => saveText(window.localStorage, WORK_ANSWERS, key, text === (audit.answer ?? '') ? '' : text), [key, text, audit.answer])
  const save = () => act(() => updateWork(item.id, { auditAnswer: { name: audit.name, text } })).then((saved) => saved && setChanging(false))
  if (audit.answer && !changing)
    return (
      <li className="audit-gate-row">
        <div>
          ◆ <b>{audit.name}</b> <span className="muted">answered: {audit.answer}</span>{' '}
          <button className="link-button" onClick={() => setChanging(true)}>
            Change
          </button>
        </div>
      </li>
    )
  return (
    <li className="audit-gate-row">
      <div>
        ● <b>{audit.name}</b> <span className="muted">{audit.note || 'Claude left no note. Ask it in the chat on the right.'}</span>
      </div>
      <div className="audit-gate-answer">
        <textarea className="wk-own" rows={2} value={text} onChange={(event) => setText(event.target.value)} placeholder="Your answer, for example: go on, Dana owns that flag" aria-label={`Your answer to ${audit.name}`} />
        <ActionButton className="btn" disabled={text.trim() === '' && !audit.answer} onClick={save}>
          Save answer
        </ActionButton>
      </div>
    </li>
  )
}

export const AuditGate = ({ item, act, step }: { item: WorkView; act: Act; step: (body: { step: StepName } & Record<string, unknown>) => unknown }) => {
  const raised = item.audits.filter((audit) => audit.status !== 'pass')
  const open = openAudits(item)
  if (raised.length === 0) return null
  const rows = (
    <ul className="audit-gate">
      {raised.map((audit) => (
        <AuditRow key={audit.name} item={item} audit={audit} act={act} />
      ))}
    </ul>
  )
  if (open.length === 0) return rows
  const untouched = (item.launch?.started.length ?? 0) === 0
  return (
    <div id="open-audits">
      <NeedsYou
        title={open.length === 1 ? 'An open audit blocks the build' : `${open.length} open audits block the build`}
        note={`Answer ${open.length === 1 ? 'it' : 'each one'} and Build opens; Claude gets your answers with the build.${untouched ? ' Or let Claude write the tasks again, which runs the audits again.' : ''}`}
      >
        {rows}
        {untouched && (
          <div className="wk-actions">
            <ActionButton className="btn" disabled={item.running} onClick={() => step({ step: 'split' })}>
              Write the tasks again
            </ActionButton>
          </div>
        )}
      </NeedsYou>
    </div>
  )
}

export const BuildBlocked = ({ reason }: { reason: string }) => (
  <span className="audit-gate-reason">
    ■ {reason}{' '}
    <button className="link-button" onClick={() => document.getElementById('open-audits')?.scrollIntoView({ behavior: 'smooth', block: 'center' })}>
      Show
    </button>
  </span>
)
