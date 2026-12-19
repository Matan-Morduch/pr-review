import { useState } from 'react'
import { runAsYou, runWorkStep, updateWork, type WorkView } from '../../api'
import { ClaudeFull } from '../../components/ClaudeAnswer'
import { MarkdownDoc } from '../../components/Markdown'
import { firstSentence } from '../../lib/firstSentence'
import { commandRunOf } from '../../work/runAsYou'
import { extraSteps, taskSteps, type TaskReport } from '../../work/task'
import { readTicketEdit, saveTicketEdit } from '../../work/ticketDraftEdit'
import type { Finding } from '../itemBug'
import type { ChildStage, ItemAction, ItemTone, StackRow } from '../itemTypes'
import { Btn, Group, LinkBtn, Label, Pill, Row, Sheet } from '../ui/kit'
import { useKept } from './store'
import { slackHref } from '../../lib/slackLink'
import { buildReportPlace, buildReportTitle, reportDay, reportPrLinks, reportWrittenAt } from './buildReport'
import { withNote } from './Note'
import { copyText } from '../../lib/copyText'

const WaysForward = ({ finding, ticket, act }: { finding: Finding; ticket: boolean; act: (action: ItemAction) => unknown }) => {
  const way = (label: string, name: ItemAction['do'], data?: Record<string, string>) => <Btn onClick={() => act({ label, do: name, ...(data ? { data } : {}) })}>{label}</Btn>
  return (
    <Group label="Ways forward">
      <Row tone="moving" title={`Look deeper${finding.next ? `: ${finding.next}` : ''}`} pill={<Pill tone="moving">Claude suggests</Pill>} actions={way('Look deeper', 'look-into', finding.next ? { note: finding.next } : undefined)} />
      {(finding.causes ?? []).map(({ cause, evidence }, at) => (
        <Row key={cause} tone="waiting" title={`Cause ${at + 1}: ${cause}`} detail={evidence} actions={way('Fix this cause', 'fix', { cause })} />
      ))}
      {!finding.causes?.length && <Row tone="waiting" title="Fix it with what is known" actions={way('Fix it here', 'fix')} />}
      {ticket && <Row tone="waiting" title="Make it a ticket" detail="Claude drafts it, you read it and create it" actions={way('Draft a ticket', 'draft-ticket')} />}
      <Row tone="waiting" title="Hand over to a teammate" actions={way('Hand over', 'hand-over')} />
      <Row tone="waiting" title="Not a bug" actions={way('Not a bug', 'not-a-bug')} />
    </Group>
  )
}

export const FindingCard = ({ finding, ticket = false, act }: { finding: Finding; ticket?: boolean; act?: (action: ItemAction) => unknown }) => (
  <section className="sf-card" aria-label="Cause">
    <div className="sf-section-head">
      <h3>{finding.sure ? 'Cause' : 'Claude is not sure'}</h3>
      {(finding.area !== 'unclear' || !finding.sure) && <Pill tone="moving">{finding.area === 'unclear' ? 'area unclear' : finding.area}</Pill>}
      <Pill tone={finding.sure ? 'done' : 'you'}>{finding.sure ? 'confident' : 'not sure'}</Pill>
    </div>
    <MarkdownDoc text={finding.summary} />
    {finding.example && (
      <details>
        <summary className="sf-muted">Example</summary>
        <MarkdownDoc text={finding.example} />
      </details>
    )}
    {act && !finding.sure && <WaysForward finding={finding} ticket={ticket} act={act} />}
  </section>
)

export const IdeaSoFar = ({ work }: { work: WorkView }) => {
  const [full, setFull] = useState(false)
  const idea = work.idea
  if (!idea && !work.ideaDoc) return null
  const line = (label: string, parts: string[]) =>
    parts.length > 0 && (
      <div>
        <b>{label}</b> <span className="sf-muted">{parts.join(' · ')}</span>
      </div>
    )
  return (
    <section className="sf-card" aria-label="Idea so far">
      <div className="sf-section-head">
        <h3>Idea so far</h3>
        <span className="sf-right sf-muted">
          kept by Claude
          {work.ideaDoc && (
            <button type="button" className="sf-btn ghost" onClick={() => setFull(true)}>
              Full screen
            </button>
          )}
        </span>
      </div>
      {full && work.ideaDoc && <ClaudeFull text={work.ideaDoc} title={work.title} onClose={() => setFull(false)} />}
      {idea && (
        <>
          {line('Problem', [idea.problem].filter(Boolean))}
          {line('Keep', idea.keep)}
          {line('Shape', idea.change)}
          {line('Open', idea.open.length > 0 ? idea.open : ['Nothing open'])}
        </>
      )}
      {work.ideaDoc && (
        <details open={!idea}>
          <summary className="sf-muted">The whole page</summary>
          <MarkdownDoc text={work.ideaDoc} />
        </details>
      )}
    </section>
  )
}

export const DraftSheet = ({ work, onClose, saved }: { work: WorkView; onClose: () => void; saved: () => Promise<void> }) => {
  const draft = work.ticketDraft
  const [edit, setEdit] = useState(() => (draft ? (readTicketEdit(window.localStorage, work.id, draft) ?? draft) : null))
  const [sure, setSure] = useState(false)
  if (!draft || !edit) return null
  const change = (next: typeof edit) => {
    setEdit(next)
    saveTicketEdit(window.localStorage, work.id, draft, next)
  }
  const create = async () => {
    await updateWork(work.id, { ticketDraft: edit })
    await runWorkStep(work.id, { step: 'create-ticket', guided: true })
    saveTicketEdit(window.localStorage, work.id, draft, null)
    onClose()
    await saved()
  }
  if (sure)
    return (
      <Sheet
        title="Create a ticket in Linear?"
        onClose={() => setSure(false)}
        actions={
          <>
            <Btn onClick={() => setSure(false)}>Cancel</Btn>
            <Btn look="primary" onClick={create}>
              Yes, create it
            </Btn>
          </>
        }
      >
        <span className="sf-muted">This writes outside the app: one new ticket, assigned to you.</span>
        <div className="sf-card">
          <b>{edit.title}</b>
        </div>
      </Sheet>
    )
  return (
    <Sheet
      wide
      title="Draft ticket"
      onClose={onClose}
      actions={
        <>
          <Btn onClick={onClose}>Keep it for later</Btn>
          <Btn look="primary" disabled={!edit.title.trim() || !edit.description.trim()} onClick={() => setSure(true)}>
            Create in Linear…
          </Btn>
        </>
      }
    >
      <label className="sf-field">
        <span className="sf-muted">Title</span>
        <input value={edit.title} onChange={(event) => change({ ...edit, title: event.target.value })} />
      </label>
      <label className="sf-field">
        <span className="sf-muted">Description</span>
        <textarea rows={10} value={edit.description} onChange={(event) => change({ ...edit, description: event.target.value })} />
      </label>
      <span className="sf-muted">Nothing is sent yet.</span>
    </Sheet>
  )
}

const ReportBody = ({ report, summary = true }: { report: TaskReport; summary?: boolean }) => (
  <>
    {summary && <MarkdownDoc text={report.summary} />}
    {report.tested && <div className="sf-row-detail">Tested: {report.tested}</div>}
    {report.logs && <div className="sf-row-detail">Production logs: {report.logs}</div>}
    {report.ticket && (
      <a href={`https://linear.app/sayanchor/issue/${report.ticket}`} target="_blank" rel="noreferrer">
        {report.ticket}
      </a>
    )}
  </>
)

// Once its PRs are merged, what the build session said at its end is history: folded, dated, with no button to act on.
export const BuildReportHistory = ({ work, stage, rows }: { work: WorkView; stage: ChildStage; rows: readonly StackRow[] }) => {
  const report = work.task?.report
  if (!report || buildReportPlace(report.status, stage, rows) !== 'history') return null
  return (
    <details aria-label="Build report">
      <summary className="sf-muted">{buildReportTitle(reportWrittenAt(work.messages))}</summary>
      <ReportBody report={report} />
    </details>
  )
}

const STEP_TONE: Record<string, ItemTone> = { done: 'done', now: 'moving', failed: 'stopped', waiting: 'you', next: 'waiting' }

// A closed task shows its plan as it was; nothing on it asks for more work.
export const TaskPlan = ({ work, note, saved, act, closed = false, stage, rows }: { note: string; work: WorkView; saved: () => Promise<void>; act: (run: () => Promise<unknown>) => Promise<unknown>; closed?: boolean; stage: ChildStage; rows: readonly StackRow[] }) => {
  const [edits, setEdits] = useKept(`work:${work.id}`, 'plan-edits', '')
  const task = work.task
  if (!task) return null
  const state = work.running && work.step?.name === 'task-run' ? 'running' : work.step?.status === 'error' ? 'failed' : task.report ? 'done' : 'idle'
  const steps = taskSteps(task.plan, task.reached, state, task.report)
  const extra = extraSteps(task.plan, task.reached)
  const asked = task.report?.status === 'waiting' ? task.report.runAsYou : undefined
  const options = task.report?.status === 'waiting' ? (task.report.options ?? []) : []
  const run = commandRunOf(task)
  const place = task.report ? buildReportPlace(task.report.status, stage, rows) : 'main'
  const links = task.report ? reportPrLinks(task.report.prUrl, rows) : []
  const writtenAt = reportWrittenAt(work.messages)
  return (
    <>
      {asked && (
        <section className="sf-card" id="run-as-you" aria-label="Run as you">
          <div className="sf-section-head">
            <h3>Run as you</h3>
            <span className="sf-muted">logged in Activity</span>
          </div>
          {asked.why && <div className="sf-row-detail">{asked.why}</div>}
          <pre className="sf-code">
            cd {asked.cwd}
            {'\n'}
            {asked.command}
          </pre>
          <div className="sf-card-actions">
            <Btn onClick={() => copyText(`cd ${asked.cwd} && ${asked.command}`)}>Copy</Btn>
            <Btn disabled={run?.status === 'running'} onClick={() => runAsYou(work.id).then(saved)}>
              {run?.status === 'running' ? 'Running…' : `Run it for me on ${work.machineName}`}
            </Btn>
          </div>
        </section>
      )}
      {options.length > 0 && !work.running && (
        <section className="sf-card" id="task-options" aria-label="Claude waits for your choice">
          <h3>Claude needs your choice</h3>
          {task.report?.summary && <MarkdownDoc text={task.report.summary} />}
          <p className="sf-choice-question">{task.report?.waitingFor || 'How should I go on?'}</p>
          <ul className="sf-group">
            {options.map((option) => (
              <Row
                key={option.key}
                title={option.label}
                pill={task.report?.recommended === option.key && <Pill tone="moving">Recommended</Pill>}
                detail={option.detail}
                actions={<Btn onClick={() => act(() => withNote(note, async (context) => (await runWorkStep(work.id, { step: 'task-run', approve: `${task.report?.waitingFor || 'the next step'} Matan chose: ${option.label}`, context }), true)))}>Choose</Btn>}
              />
            ))}
          </ul>
        </section>
      )}
      {run && run.status !== 'running' && (
        <details open={run.status === 'failed'}>
          <summary>{run.status === 'done' ? 'The command ran' : 'The command failed'}</summary>
          <pre className="sf-code">{run.output.slice(-4000) || '(no output)'}</pre>
        </details>
      )}
      {task.report && place === 'main' && (
        <section className="sf-card" aria-label="Report">
          <div className="sf-section-head">
            <h3>{task.report.status === 'waiting' ? 'So far' : 'Report'}</h3>
            {task.report.status === 'done' && writtenAt && <span className="sf-muted">written {reportDay(writtenAt)}</span>}
            {links.length > 0 && (
              <div className="sf-right">
                {links.map((link) => (
                  <LinkBtn key={link.href} href={link.href}>
                    {link.label}
                  </LinkBtn>
                ))}
              </div>
            )}
          </div>
          <ReportBody report={task.report} summary={!(options.length > 0 && !work.running)} />
        </section>
      )}
      <Label>Plan</Label>
      <ol className="sf-group sf-lines" aria-label="Plan">
        {steps.map((step, at) => (
          <Row key={step.key} tone={STEP_TONE[step.state]} title={`${at + 1}. ${step.label}`} detail={firstSentence(step.note || task.plan[at]?.detail || '')} more={step.note || task.plan[at]?.detail || ''} actions={task.plan[at]?.asksFirst && <Pill tone="you">asks you first</Pill>} />
        ))}
      </ol>
      {extra.length > 0 && (
        <>
          <Label>Also done · not in the plan</Label>
          <ol className="sf-group sf-lines" aria-label="Also done, not in the plan">
            {extra.map((step) => (
              <Row key={step.key} tone="done" title={firstSentence(step.note) || step.key} more={step.note.trim() !== firstSentence(step.note) ? step.note : ''} />
            ))}
          </ol>
        </>
      )}
      {Object.keys(task.found).length > 0 && !task.approvedAt && <div className="sf-muted">Claude found: {Object.entries(task.found).map(([key, value]) => `${key} ${value}`).join(' · ')}</div>}
      {task.questions.length > 0 && !task.approvedAt && !closed && (
        <section className="sf-card">
          <h3>Claude asks</h3>
          <ul>
            {task.questions.map((question) => (
              <li key={question}>{question}</li>
            ))}
          </ul>
        </section>
      )}
      {!task.approvedAt && !work.running && !closed && (
        <section className="sf-card">
          <label className="sf-field">
            <span className="sf-muted">Change the plan, or add something Claude should know</span>
            <textarea value={edits} onChange={(event) => setEdits(event.target.value)} aria-label="Changes to the plan" />
          </label>
          <div className="sf-card-actions">
            <Btn disabled={!edits.trim()} onClick={() => act(() => runWorkStep(work.id, { step: 'task-plan', context: edits }).then(() => setEdits('')))}>
              Ask for a new plan
            </Btn>
          </div>
        </section>
      )}
    </>
  )
}

export const AlertCard = ({ work, source }: { work: WorkView; source: string | null }) => {
  const thread = work.links.find((link) => link.kind === 'slack')?.url
  if (!thread || work.archived) return null
  return (
    <section className="sf-card" aria-label="The alert">
      <div className="sf-section-head">
        {work.alert?.summary ? <h3>In short</h3> : null}
        <span className="sf-muted">{source ?? 'from Slack'}</span>
        <div className="sf-right">
          <a className="sf-btn ghost" href={slackHref(thread)} target={slackHref(thread) === thread ? '_blank' : undefined} rel="noreferrer">
            Open the alert
          </a>
        </div>
      </div>
      {work.alert?.summary ? <MarkdownDoc text={work.alert.summary} /> : <div>{work.title}</div>}
      {!work.alert && work.running && <div className="sf-row-detail">Claude adds 👀 to it first, so the channel sees that someone is on it. That is all it writes.</div>}
    </section>
  )
}
