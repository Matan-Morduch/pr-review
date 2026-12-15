import { useState } from 'react'
import { fetchWorkSpec, workRawUrl, type WorkView } from '../../api'
import { MarkdownDoc } from '../../components/Markdown'
import { useBugDetail } from '../../hub/bugDetail'
import { timeAgo } from '../../lib/time'
import type { DesignBoard, StepName } from '../../work/work'
import { Btn, Label, Loading, Problem, Row, Segmented, Sheet } from '../ui/kit'
import { useLoaded } from '../settings/parts'
import { type PageId, planStepsOf, readingOf } from './reading'
import { ticketGist } from './ticketGist'
import './reading.css'

export const Board = ({ work, board }: { work: WorkView; board: DesignBoard }) => (
  <figure className="sf-board">
    {board.file ? <iframe src={workRawUrl(work.id, board.file, 'design')} title={board.title || board.name} sandbox="" loading="lazy" /> : <p className="sf-muted">This board was described but not saved.</p>}
    <figcaption>
      {board.file ? (
        <a href={workRawUrl(work.id, board.file, 'design')} target="_blank" rel="noreferrer">
          {board.title || board.name}
        </a>
      ) : (
        board.title || board.name
      )}{' '}
      <span className="sf-muted">{board.summary}</span>
    </figcaption>
  </figure>
)

const Ticket = ({ id }: { id: string }) => {
  const loaded = useBugDetail(id)
  if (loaded.state === 'loading') return <Loading>Reading the ticket from Linear…</Loading>
  if (loaded.state === 'failed') return <Problem>The ticket could not be read: {loaded.reason}</Problem>
  const { bug } = loaded
  if (!bug) return <p className="sf-muted">Linear is not connected, or the ticket is gone.</p>
  return (
    <>
      <p className="sf-muted">
        {[bug.state, bug.assignee ?? 'nobody assigned', bug.creator && `opened by ${bug.creator}`].filter(Boolean).join(' · ')} ·{' '}
        <a href={bug.url} target="_blank" rel="noreferrer">
          Open in Linear
        </a>
      </p>
      {bug.description.trim() ? <MarkdownDoc text={bug.description} /> : <p className="sf-muted">The ticket has no description.</p>}
      <Label>Comments · {bug.comments.length}</Label>
      {bug.comments.map((comment) => (
        <div key={comment.id} className="sf-card">
          <b>{comment.author}</b> <span className="sf-muted">{timeAgo(comment.at)}</span>
          <MarkdownDoc text={comment.body} />
        </div>
      ))}
    </>
  )
}

// What the ticket says, in its first paragraph: the whole ticket and its comments are one click away.
const TicketGist = ({ id, readAll }: { id: string; readAll: () => void }) => {
  const loaded = useBugDetail(id)
  if (loaded.state === 'loading') return <Loading>Reading the ticket from Linear…</Loading>
  if (loaded.state === 'failed') return <Problem>The ticket could not be read: {loaded.reason}</Problem>
  const { bug } = loaded
  if (!bug) return <p className="sf-muted">Linear is not connected, or the ticket is gone.</p>
  const gist = ticketGist(bug.description)
  const comments = bug.comments.length
  return (
    <>
      <b>The ticket</b>
      {gist.text ? <MarkdownDoc text={gist.text} /> : <p className="sf-muted">{gist.more ? 'Only notes for agents.' : 'The ticket has no description.'}</p>}
      <div className="sf-gist-actions">
        {(gist.more || comments > 0) && (
          <Btn look="ghost" onClick={readAll}>
            {comments > 0 ? `Read all · ${comments} ${comments === 1 ? 'comment' : 'comments'}` : 'Read all'}
          </Btn>
        )}
        <a href={bug.url} target="_blank" rel="noreferrer">
          Open in Linear
        </a>
      </div>
    </>
  )
}

const Understood = ({ work }: { work: WorkView }) => {
  const { understand } = work
  if (!understand) return null
  return (
    <>
      <p>
        <b>In one sentence:</b> {understand.summary}
      </p>
      {understand.parts.map((part, at) => {
        const board = work.design.find((candidate) => candidate.name === part.board)
        return (
          <section key={part.title}>
            <h3>
              {at + 1}. {part.title}
            </h3>
            <MarkdownDoc text={part.text} />
            {board && <Board work={work} board={board} />}
          </section>
        )
      })}
      {understand.edgeCases.length > 0 && (
        <>
          <Label>Edge cases</Label>
          <ul>
            {understand.edgeCases.map((edge) => (
              <li key={edge.when}>
                <b>When</b> {edge.when} <b>then</b> {edge.then} <span className="sf-muted">· {edge.source}</span>
              </li>
            ))}
          </ul>
        </>
      )}
      {understand.unclear.length > 0 && (
        <>
          <Label>Still unclear</Label>
          <ul>
            {understand.unclear.map((point) => (
              <li key={point}>{point}</li>
            ))}
          </ul>
        </>
      )}
    </>
  )
}

const SpecFile = ({ work, name }: { work: WorkView; name: 'spec' | 'tasks' | 'split' }) => {
  const [load] = useState(() => () => fetchWorkSpec(work.id))
  const { data, error } = useLoaded(load)
  if (error) return <Problem>{error}</Problem>
  return data ? <MarkdownDoc text={data[name] || 'Not written yet.'} /> : <Loading>Reading it from {work.machineName}…</Loading>
}

const Check = ({ work }: { work: WorkView }) => {
  const { check } = work
  if (!check) return null
  return (
    <>
      <p className="sf-muted">Compared {timeAgo(check.at)}. Nothing was changed.</p>
      {check.status === 'agree' && <p>The spec and the design agree.</p>}
      {check.status === 'error' && <p>The last comparison failed. Run it again from ⋯ Run….</p>}
      <ul className="sf-group">
        {check.differences.map((difference) => (
          <Row key={`${difference.where}${difference.spec}`} tone="you" title={difference.where} detail={`The spec says ${difference.spec}; the design shows ${difference.design}. ${difference.suggestion}`} />
        ))}
      </ul>
    </>
  )
}

export const ReadingSheet = ({ ticket, work, open, setOpen }: { ticket: string | null; work: WorkView | null; open: PageId; setOpen: (page: PageId | null) => void }) => (
  <Sheet title={ticket ?? work?.title ?? ''} wide onClose={() => setOpen(null)} actions={<Btn onClick={() => setOpen(null)}>Done</Btn>}>
    <Segmented label="What to read" value={open} onChange={setOpen} choices={readingOf(ticket, work).map((page) => ({ value: page.id, label: page.label }))} />
    <div className="sf-reading-page">
      {open === 'ticket' && ticket && <Ticket id={ticket} />}
      {work && open === 'understood' && <Understood work={work} />}
      {work && open === 'design' && work.design.map((board) => <Board key={board.name} work={work} board={board} />)}
      {work && (open === 'spec' || open === 'tasks' || open === 'split') && <SpecFile key={open} work={work} name={open} />}
      {work && open === 'check' && <Check work={work} />}
    </div>
  </Sheet>
)

// Everything Claude worked from and wrote before the build, one click away on the item.
// Before Claude looked into a bug, its ticket is all there is to read, so it is on the page and not behind a click.
export const Reading = ({ ticket, work, inline = false }: { ticket: string | null; work: WorkView | null; inline?: boolean }) => {
  const [open, setOpen] = useState<PageId | null>(null)
  const pages = readingOf(ticket, work)
  if (pages.length === 0) return null
  const sheet = open && <ReadingSheet ticket={ticket} work={work} open={open} setOpen={setOpen} />
  if (inline && ticket)
    return (
      <section className="sf-card sf-gist" aria-label="The ticket">
        <TicketGist id={ticket} readAll={() => setOpen('ticket')} />
        {sheet}
      </section>
    )
  return (
    <section className="sf-card sf-reading" aria-label="Read">
      <b>Read</b>
      <div>
        {pages.map((page) => (
          <Btn key={page.id} look="ghost" onClick={() => setOpen(page.id)}>
            {page.label}
          </Btn>
        ))}
      </div>
      {sheet}
    </section>
  )
}

export const PlanAgain = ({ work, run }: { work: WorkView; run: (step: StepName, extra?: Record<string, unknown>) => unknown }) => (
  <>
    {planStepsOf(work).map((step) => (
      <Row
        key={step.step}
        title={step.title}
        detail={step.detail}
        actions={
          <Btn disabled={work.running} onClick={() => run(step.step, step.extra)}>
            Run
          </Btn>
        }
      />
    ))}
  </>
)
