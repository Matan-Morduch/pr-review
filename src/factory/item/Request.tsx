import { changeImprovement, moveTicket } from '../../api'
import type { JobView } from '../../api'
import { MarkdownDoc } from '../../components/Markdown'
import { type Improvement, lastDevtestOf, moveOffer, ticketOf } from '../../hub/improvements'
import { parseDevtest } from '../../hub/devtest'
import { refreshHub, useHub } from '../../hub/useHub'
import type { JobRequest } from '../../hub/jobs'
import { timeAgo } from '../../lib/time'
import { Btn, LinkBtn, Pill, showToast, Strip } from '../ui/kit'
import { readable } from '../runText'
import { fileOfRequest, saveFile } from './requestFile'

interface Props {
  request: Improvement
  project: string
  jobs: JobView[]
  ask: (request: JobRequest) => unknown
  act: (work: () => Promise<unknown>) => Promise<unknown>
}

// An improvement somebody asked for in Slack: what is asked, what Claude thinks of it, and what else you can do with it.
export const Request = ({ request, project, jobs, ask, act }: Props) => {
  const input = { id: request.id, title: request.title, detail: request.detail, link: request.link }
  const busy = jobs.some((job) => job.subject === request.id && (job.state === 'queued' || job.state === 'running'))
  const change = (next: { ignored?: boolean; wait?: boolean }) => act(() => changeImprovement(project, { id: request.id, ...next }))
  const { hub } = useHub()
  const ticket = ticketOf(request, jobs)
  const state = hub?.projects.find((candidate) => candidate.ticket === project)?.tickets.find((candidate) => candidate.id === ticket)?.state ?? null
  const test = lastDevtestOf(request.id, jobs)
  const offer = ticket && test?.state === 'done' ? moveOffer(parseDevtest(test.result), state) : []
  const waits = Boolean(request.waitingSince)
  return (
    <section className="sf-card" aria-label="The request">
      <h3>What is asked</h3>
      {request.update && (
        <p>
          <Pill tone="you">From Slack, {timeAgo(request.updatedAt)}</Pill> {request.update}
        </p>
      )}
      <p>{request.detail}</p>
      {request.research && (
        <details open>
          <summary>Research{request.researchedAt ? ` · ${timeAgo(request.researchedAt)}` : ''}</summary>
          <MarkdownDoc text={readable(request.research)} />
        </details>
      )}
      {offer.length > 0 && (
        <Strip
          title="The test on demo passed."
          action={offer.map((target) => (
            <Btn key={target} onClick={() => act(() => moveTicket(project, ticket, target).then(({ moved }) => (showToast(moved), refreshHub(true))))}>
              {target}
            </Btn>
          ))}
        >
          {ticket} is {state}. Move it to:
        </Strip>
      )}
      <div className="sf-card-actions">
        {request.link && (
          <LinkBtn look="ghost" href={request.link} external>
            Open the thread
          </LinkBtn>
        )}
        {request.research && (
          <Btn look="ghost" onClick={() => saveFile(fileOfRequest(request))}>
            Download as a file
          </Btn>
        )}
        {request.research && !request.ignored && (
          <Btn disabled={busy} onClick={() => ask({ kind: 'research', subject: request.id, input })}>
            Look into it again
          </Btn>
        )}
        {request.prUrl && !request.ignored && (
          <Btn disabled={busy} title="Claude tests only this request on demo and reports what it finds. No pull request." onClick={() => ask({ kind: 'devtest', subject: request.id, input: { scope: ticket || request.id, what: request.title } })}>
            {test ? 'Test it on demo again' : 'Test it on demo'}
          </Btn>
        )}
        {waits ? (
          <Btn onClick={() => change({ wait: false })}>Bring it back now</Btn>
        ) : (
          request.link && !request.ignored && (request.status === 'undecided' || request.status === 'todo') && <Btn onClick={() => change({ wait: true })}>Wait for new replies</Btn>
        )}
        {!request.ignored && <Btn onClick={() => change({ ignored: true })}>Not interested</Btn>}
        {request.ignored && <Btn onClick={() => change({ ignored: false })}>Put it back</Btn>}
      </div>
    </section>
  )
}
