import { useState } from 'react'
import type { JobView } from '../../api'
import { MarkdownDoc } from '../../components/Markdown'
import { bugMedia, type DevtestBug, ticketRequest } from '../../hub/devtest'
import type { JobRequest } from '../../hub/jobs'
import { personName } from '../handOver'
import { MediaStrip } from '../../hub/MediaViewer'
import { Btn, Label, Pill, Sheet } from '../ui/kit'
import { useKept } from './store'

// One bug of a dev test, with everything Claude wrote down and filmed.
export const BugStory = ({ bug, job }: { bug: DevtestBug; job: JobView }) => (
  <section className="sf-card" aria-label="What the test on demo found">
    <div className="sf-section-head">
      <h3>{bug.summary || bug.title}</h3>
      <Pill tone="moving">{bug.area}</Pill>
      <Pill tone={bug.sure ? 'done' : 'you'}>{bug.sure ? 'confident' : 'Claude is not sure'}</Pill>
    </div>
    <MediaStrip jobId={job.id} media={bugMedia(bug)} limit={8} />
    {bug.actual && (
      <div>
        <b>What the user sees</b> {bug.actual}
      </div>
    )}
    {bug.expected && (
      <div>
        <b>What should happen</b> {bug.expected}
      </div>
    )}
    {bug.why && (
      <div>
        <b>Why it happens</b> {bug.why}
      </div>
    )}
    {(bug.steps.length > 0 || bug.today) && (
      <>
        <Label>Steps to reproduce</Label>
        {bug.steps.length > 0 ? (
          <ol>
            {bug.steps.map((step, at) => (
              <li key={at}>{step.text}</li>
            ))}
          </ol>
        ) : (
          <MarkdownDoc text={bug.today} />
        )}
      </>
    )}
    {bug.dev && (
      <details>
        <summary className="sf-muted">For developers</summary>
        <MarkdownDoc text={bug.dev} />
      </details>
    )}
  </section>
)

// Nothing is created before this sheet; what you add here goes into the ticket.
export const TicketSheet = ({ bug, job, fullstack, ask, onClose }: { bug: DevtestBug; job: JobView; fullstack: string | null; ask: (request: JobRequest) => Promise<unknown>; onClose: () => void }) => {
  const [note, setNote] = useKept(`devtest:${job.id}`, `note:${bug.title}`, '')
  const hands = bug.area === 'frontend'
  const create = async (then: 'none' | 'fix') => {
    await ask(ticketRequest(bug, then, job.id, note.trim()))
    setNote('')
    onClose()
  }
  return (
    <Sheet
      title="Create a ticket in Linear?"
      onClose={onClose}
      actions={
        <>
          <Btn onClick={onClose}>Cancel</Btn>
          <Btn disabled={hands && !fullstack} title={hands && !fullstack ? 'Choose who gets the frontend bugs on the project page first' : undefined} onClick={() => create('fix')}>
            {hands ? `Create the ticket and give it to ${personName(fullstack ?? 'a teammate')}` : 'Create the ticket and fix it'}
          </Btn>
          <Btn look="primary" onClick={() => create('none')}>
            Create ticket
          </Btn>
        </>
      }
    >
      <span className="sf-muted">A new bug ticket with the steps and pictures, assigned to you.</span>
      <div className="sf-card">
        <b>{bug.title}</b>
      </div>
      <label className="sf-field">
        <span className="sf-muted">Anything to add (optional)</span>
        <textarea rows={3} value={note} placeholder="Who reported it, a customer, how urgent, a link" onChange={(event) => setNote(event.target.value)} />
      </label>
    </Sheet>
  )
}
