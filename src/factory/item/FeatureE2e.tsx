import { useState } from 'react'
import { type JobView, requestJob } from '../../api'
import { bugOutcome, bugSubject, isTestRepo, mediaUrl } from '../../hub/devtest'
import { askSubject } from '../../hub/devtestQuestions'
import { E2E_REPO, type E2eBug, e2eBugTicket, e2eFlowOf, e2eMachineNeed, type E2eReadiness, e2eStartInput, e2eStartNeeds, type E2eStartNeeds, type E2eTarget, e2eTargetOf, isE2eKind, parseE2eRun, parseE2eShip, prNumberOf, type TestidAsk } from '../../hub/featureE2e'
import type { Rollout } from '../../hub/automation'
import type { JobRequest } from '../../hub/jobs'
import { MarkdownDoc } from '../../components/Markdown'
import { openRun } from '../activity/openRun'
import { StopRun } from '../activity/StopRun'
import { call, useResource } from '../shell/api'
import type { StackRow } from '../itemTypes'
import { Btn, Pill, Problem, Row, Sheet } from '../ui/kit'
import { readKept, saveKept, useKept } from './store'
import { timeAgo } from '../../lib/time'
import './featureE2e.css'

type Act = (what: () => Promise<unknown>) => Promise<unknown>

const ask = (question: string): JobRequest => ({ kind: 'ask', subject: askSubject(question), input: { questions: question } })
const asked = (question: string, jobs: readonly JobView[]) => jobs.some((job) => job.kind === 'ask' && job.subject === askSubject(question) && job.state !== 'failed')
const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`
const minutes = (from: string | null, to: string | null) => (from && to ? Math.max(1, Math.round((Date.parse(to) - Date.parse(from)) / 60_000)) : 0)
const took = (job: JobView) => {
  const spent = minutes(job.startedAt, job.finishedAt)
  return spent >= 60 ? `${Math.floor(spent / 60)}h ${String(spent % 60).padStart(2, '0')}m` : spent > 0 ? `${spent} min` : ''
}

export const RUN_ROW = { title: 'Feature E2E suite', detail: 'lasting Playwright suite in playwright-e2e · runs in CI on demo · stops at the results and before shipping · ~2–4 h' }

/* ---------- the one click ---------- */

type Readiness = E2eReadiness & { machine: string }

const featurePrs = (rows: readonly StackRow[]) => rows.filter((row) => row.kind === 'pr' && row.repo !== null && row.number !== null && !isTestRepo(row.repo))

const targetOf = (rows: readonly StackRow[], rollouts: readonly Pick<Rollout, 'number' | 'state'>[], jobs: readonly JobView[]): E2eTarget => {
  const prs = featurePrs(rows)
  const lastMerge = prs.map((row) => row.mergedAt ?? '').sort().at(-1) ?? ''
  const devtest = jobs.findLast((job) => job.kind === 'devtest' && !job.input.scope && job.state === 'done' && !job.stopped)
  return e2eTargetOf({ prs: prs.map((row) => ({ number: row.number ?? 0, merged: row.status === 'merged' })), onDemo: rollouts.filter((rollout) => rollout.state === 'on-demo').map((rollout) => rollout.number), testedAfterMerge: Boolean(devtest && lastMerge && (devtest.startedAt ?? devtest.createdAt) > lastMerge) })
}

const readinessOfProject = (project: string, fresh: boolean): Promise<Readiness | string> =>
  call<Readiness>(`/e2e/readiness?ticket=${encodeURIComponent(project)}${fresh ? '&fresh=1' : ''}`).catch((error: unknown) => (error instanceof Error ? error.message : String(error)))

// Run starts the suite at once with everything the app knows. Only what it cannot fill in opens a small sheet.
export const useE2eStart = ({ project, item, rows, rollouts, jobs, act }: { project: string; item: string; rows: readonly StackRow[]; rollouts: readonly Pick<Rollout, 'number' | 'state'>[]; jobs: readonly JobView[]; act: Act }) => {
  const [needs, setNeeds] = useState<E2eStartNeeds | null>(null)
  const prs = featurePrs(rows).map((row) => `${row.repo}#${row.number}`)
  const target = targetOf(rows, rollouts, jobs)
  const go = (url: string) => act(() => requestJob(project, { kind: 'e2e-run', subject: project, input: e2eStartInput({ target, url, prs }) }))
  const start = async () => {
    const missing = e2eStartNeeds({ target, readiness: await readinessOfProject(project, false) })
    if (missing) return setNeeds(missing)
    return go('')
  }
  const working = jobs.some((job) => isE2eKind(job.kind) && (job.state === 'running' || job.state === 'queued'))
  const sheet = needs && <E2eNeedsSheet project={project} item={item} needs={needs} setNeeds={setNeeds} go={go} onClose={() => setNeeds(null)} />
  return { start, sheet, blocked: prs.length === 0 ? 'The project has no pull request yet' : working ? 'A feature E2E job of this project is still working' : null }
}

const E2eNeedsSheet = ({ project, item, needs, setNeeds, go, onClose }: { project: string; item: string; needs: E2eStartNeeds; setNeeds: (needs: E2eStartNeeds) => void; go: (url: string) => Promise<unknown>; onClose: () => void }) => {
  const [url, setUrl] = useKept(item, 'e2e:target', '')
  const [failure, setFailure] = useState<string | null>(null)
  const checkAgain = async () => {
    const readiness = await readinessOfProject(project, true)
    setNeeds({ ...needs, machine: e2eMachineNeed(readiness) })
  }
  const start = async () => {
    setFailure(null)
    try {
      await go(url)
      saveKept(item, 'e2e:target', '')
      onClose()
    } catch (error) {
      setFailure(error instanceof Error ? error.message : String(error))
    }
  }
  return (
    <Sheet
      title={`Feature E2E suite · ${project}`}
      onClose={onClose}
      actions={
        <>
          <Btn onClick={onClose}>Cancel</Btn>
          <Btn look="primary" disabled={needs.machine !== null || (needs.target !== null && !url.trim())} onClick={start} busyText="Starting…">
            Run
          </Btn>
        </>
      }
    >
      {needs.target !== null && (
        <label className="sf-field">
          <span>Address of the app under test</span>
          <span className="sf-muted">The app does not know that the feature is on demo ({needs.target}). Name the environment that has the build: an https address CI can reach.</span>
          <input value={url} onChange={(event) => setUrl(event.target.value)} placeholder="https://demo.anchor-hq.io" />
        </label>
      )}
      {needs.machine !== null && (
        <div className="sf-e2e-machine">
          <span className="sf-e2e-not-ready" role="status">
            No machine is ready: {needs.machine}
          </span>
          <Btn look="ghost" onClick={checkAgain}>
            Check again
          </Btn>
        </div>
      )}
      <Problem>{failure}</Problem>
    </Sheet>
  )
}

/* ---------- the gate cards ---------- */

const PlanSheet = ({ job, onClose }: { job: JobView; onClose: () => void }) => {
  const plan = useResource<{ text: string | null; file: string }>(`/e2e/plan?job=${encodeURIComponent(job.id)}`, 10 * 60_000)
  return (
    <Sheet title={plan.data?.file ?? 'The E2E plan'} wide onClose={onClose} actions={<Btn onClick={onClose}>Done</Btn>}>
      {plan.data?.text ? <MarkdownDoc text={plan.data.text} /> : <span className="sf-muted">{plan.error ?? (plan.data ? 'The plan file is not in the worktree any more.' : 'Reading the plan from the machine…')}</span>}
    </Sheet>
  )
}

const Question = ({ item, question, jobs, channel, act, project, onAnswer }: { item: string; question: string; jobs: readonly JobView[]; channel: string | null; act: Act; project: string; onAnswer: () => void }) => {
  const [answering, setAnswering] = useState(() => readKept(item, `e2e-answer:${question}`) !== '')
  const [answer, setAnswer] = useKept(item, `e2e-answer:${question}`, '')
  const sent = asked(question, jobs)
  return (
    <li className="sf-e2e-question">
      <p>{question}</p>
      {answering && <textarea rows={2} aria-label={`Your answer to: ${question}`} value={answer} onChange={(event) => (setAnswer(event.target.value), onAnswer())} placeholder="Goes to the suite with Run again with my answers" />}
      <div className="sf-card-actions">
        {!answering && <Btn onClick={() => setAnswering(true)}>Answer…</Btn>}
        <Btn disabled={sent || !channel} title={channel ? `Posts it in ${channel}; the reply shows under Waiting on you` : "Set the project's Slack channel in Settings first"} onClick={() => act(() => requestJob(project, ask(question)))}>
          {sent ? 'Sent to product' : 'Send to product'}
        </Btn>
      </div>
    </li>
  )
}

const answersOf = (item: string, questions: readonly string[]) =>
  questions
    .map((question) => [question, readKept(item, `e2e-answer:${question}`).trim()] as const)
    .filter(([, answer]) => answer)
    .map(([question, answer], at) => `${at + 1}. ${question}\n   ${answer}`)
    .join('\n')

const Testid = ({ ask: request, index, job, act }: { ask: TestidAsk; index: number; job: JobView; act: Act }) => {
  const requested = Array.isArray(job.result?.requested) && job.result.requested.includes(index)
  return (
    <Row
      title={`${request.element}${request.surface ? ` · ${request.surface}` : ''}`}
      detail={`${request.tcs.join(', ') || 'no case'} blocked${request.enumName ? ` · ${request.enumName}` : ''}`}
      actions={
        request.pr ? (
          <Btn disabled={requested} title="Adds a request to the PR's review. It goes out with your next Send review there; this job never edits mono." onClick={() => act(() => call('/e2e/testid', { job: job.id, index }))}>
            {requested ? `Asked on #${request.pr.split('#')[1]}` : `Ask on #${request.pr.split('#')[1]}`}
          </Btn>
        ) : (
          <span className="sf-muted">no pull request named</span>
        )
      }
    />
  )
}

const BugRow = ({ project, job, bug, jobs, act }: { project: string; job: JobView; bug: E2eBug; jobs: readonly JobView[]; act: Act }) => {
  const [editing, setEditing] = useState(false)
  const outcome = bugOutcome(bug.title, job.dismissed ?? [], [...jobs])
  const request = e2eBugTicket(bug, job.id)
  const pictures = bug.media.length + bug.steps.filter((step) => step.media).length
  const done = outcome.state === 'created' || outcome.state === 'dismissed' || outcome.state === 'creating'
  return (
    <>
      <Row
        lead={<Pill tone="stopped">product bug</Pill>}
        title={`${bug.tc} ${bug.title}`}
        detail={[bug.reproduced && `reproduced ${bug.reproduced}`, pictures > 0 && plural(pictures, 'picture'), bug.summary].filter(Boolean).join(' · ')}
        actions={
          outcome.state === 'created' ? (
            <a className="sf-btn ghost" href={outcome.url} target="_blank" rel="noreferrer">
              {outcome.id}
            </a>
          ) : outcome.state === 'creating' ? (
            <span className="sf-muted">filing…</span>
          ) : outcome.state === 'dismissed' ? (
            <span className="sf-muted">dropped</span>
          ) : (
            <>
              {bug.media[0] && (
                <a className="sf-btn ghost" href={mediaUrl(job.id, bug.media[0].file)} target="_blank" rel="noreferrer">
                  Picture
                </a>
              )}
              <Btn look="ghost" onClick={() => act(() => call(`/jobs/dismiss-bug?ticket=${encodeURIComponent(project)}`, { id: job.id, title: bug.title }))}>
                Drop
              </Btn>
              <Btn onClick={() => setEditing(true)}>Edit…</Btn>
              <Btn title="The Ticket job files it in Linear, one write, with its pictures" onClick={() => act(() => requestJob(project, request))}>
                {outcome.state === 'failed' ? 'File again' : 'File'}
              </Btn>
            </>
          )
        }
      />
      {editing && !done && <BugEdit project={project} keep={`job:${job.id}`} request={request} act={act} onClose={() => setEditing(false)} />}
    </>
  )
}

const BugEdit = ({ project, keep, request, act, onClose }: { project: string; keep: string; request: ReturnType<typeof e2eBugTicket>; act: Act; onClose: () => void }) => {
  const [title, setTitle] = useKept(keep, `e2e-bug-title:${request.subject}`, request.input.title)
  const [detail, setDetail] = useKept(keep, `e2e-bug-detail:${request.subject}`, request.input.detail)
  const file = () =>
    act(() => requestJob(project, { ...request, input: { ...request.input, title: title.trim() || request.input.title, detail } })).then(() => {
      setTitle('')
      setDetail('')
      onClose()
    })
  return (
    <Sheet
      title="Edit the bug before it is filed"
      wide
      onClose={onClose}
      actions={
        <>
          <Btn onClick={onClose}>Cancel</Btn>
          <Btn look="primary" onClick={file}>
            File
          </Btn>
        </>
      }
    >
      <label className="sf-field">
        <span>Title</span>
        <input value={title} onChange={(event) => setTitle(event.target.value)} />
      </label>
      <label className="sf-field">
        <span>What goes into the ticket</span>
        <textarea rows={14} value={detail} onChange={(event) => setDetail(event.target.value)} />
      </label>
      <span className="sf-muted">Filed as {bugSubject(request.input.title)} under {project}, with its pictures.</span>
    </Sheet>
  )
}

const ShipSheet = ({ project, job, act, onClose }: { project: string; job: JobView; act: Act; onClose: () => void }) => {
  const run = parseE2eRun(job.result)
  const [pr, setPr] = useState(true)
  const [ci, setCi] = useState(true)
  const [comment, setComment] = useState(true)
  const ship = () => act(() => requestJob(project, { kind: 'e2e-ship', subject: project, input: { from: job.id, pr: pr ? 'yes' : 'no', ci: ci ? 'yes' : 'no', comment: pr && comment ? 'yes' : 'no' } })).then(onClose)
  return (
    <Sheet
      title="Ship the E2E suite"
      onClose={onClose}
      actions={
        <>
          <Btn onClick={onClose}>Cancel</Btn>
          <Btn look="primary" onClick={ship} busyText="Starting…">
            Ship
          </Btn>
        </>
      }
    >
      <span className="sf-muted">{[job.input.branch ? `${job.input.branch} (already pushed)` : '', run?.spec, run ? plural(run.cases.length, 'case') : ''].filter(Boolean).join(' · ')}</span>
      <fieldset className="sf-choices" aria-label="What goes out">
        <label>
          <input type="checkbox" checked={pr} onChange={(event) => setPr(event.target.checked)} />
          <span>Open a draft PR in playwright-e2e</span>
          <span className="sf-muted">from the pushed branch · triage table and the CI run link in the body · its pull_request CI runs once</span>
        </label>
        <label>
          <input type="checkbox" checked={ci} onChange={(event) => setCi(event.target.checked)} />
          <span>Keep its CI lane</span>
          <span className="sf-muted">the lane the run used becomes the lasting one: runs on later pushes to main · dispatch-only if it changes shared demo data · off: the lane is removed from the branch</span>
        </label>
        <label>
          <input type="checkbox" checked={pr && comment} disabled={!pr} onChange={(event) => setComment(event.target.checked)} />
          <span>Comment on {project}</span>
          <span className="sf-muted">PR link, CI run link and bug links · one write by the ticket job</span>
        </label>
      </fieldset>
    </Sheet>
  )
}

const GateB = ({ project, job, jobs, channel, act }: { project: string; job: JobView; jobs: readonly JobView[]; channel: string | null; act: Act }) => {
  const run = parseE2eRun(job.result)
  const [shipping, setShipping] = useState(false)
  const [reading, setReading] = useState(false)
  const keep = `job:${job.id}`
  const questions = [...new Set([...(run?.plan?.questions ?? []), ...(run?.questions ?? [])])]
  const [, setAnswers] = useState(0)
  if (!run) return null
  const testids = run.plan?.testids ?? []
  const answers = answersOf(keep, questions)
  const again = () => act(() => requestJob(project, { kind: 'e2e-run', subject: project, input: { from: job.id, answers } }))
  return (
    <section className="sf-card sf-e2e" aria-label="Gate B: the E2E run">
      <div className="sf-section-head">
        <h3>
          E2E run: {run.passed} pass · {plural(run.productBugs, 'product bug')} · {run.flaky} flaky
        </h3>
        <span className="sf-muted">{took(job)}</span>
      </div>
      <div className="sf-e2e-ci">
        {run.ciUrl ? (
          <>
            <b>Ran in CI:</b>{' '}
            <a href={run.ciUrl} target="_blank" rel="noreferrer">
              {run.ciUrl.replace('https://github.com/', '')}
            </a>
            {run.ciRuns.length > 1 && <span className="sf-muted"> · {plural(run.ciRuns.length, 'CI run')} in all</span>}
          </>
        ) : (
          <Problem>No CI run link in the answer: nothing shows that the suite ran in CI.</Problem>
        )}
      </div>
      {job.seen && <p className="sf-muted">Parked. The suite stays on {job.input.branch || 'its branch'}, pushed; you can still ship it.</p>}
      {(run.bugs.length > 0 || run.flakyCases.length > 0) && (
        <ul className="sf-group">
          {run.bugs.map((bug) => (
            <BugRow key={bug.title} project={project} job={job} bug={bug} jobs={jobs} act={act} />
          ))}
          {run.flakyCases.map((flaky) => (
            <Row key={`${flaky.tc}${flaky.title}`} lead={<Pill tone="waiting">flaky</Pill>} title={`${flaky.tc} ${flaky.title}`} detail={flaky.note || 'kept with a retry note'} actions={<Btn look="ghost" onClick={() => openRun(`job:${job.id}`)}>Open</Btn>} />
          ))}
        </ul>
      )}
      {testids.length > 0 && (
        <>
          <span className="sf-muted">Blocked testids become a request on the feature PR's review, not an edit by this job.</span>
          <ul className="sf-group">
            {testids.map((testid, index) => (
              <Testid key={`${testid.element}-${index}`} ask={testid} index={index} job={job} act={act} />
            ))}
          </ul>
        </>
      )}
      {questions.length > 0 && (
        <>
          <b>Claude asks ({questions.length}):</b>
          <ol className="sf-e2e-questions">
            {questions.map((question) => (
              <Question key={question} item={keep} question={question} jobs={jobs} channel={channel} act={act} project={project} onAnswer={() => setAnswers((times) => times + 1)} />
            ))}
          </ol>
        </>
      )}
      <div className="sf-card-actions">
        <span className="sf-muted">After the bugs:</span>
        {run.plan?.plan && <Btn onClick={() => setReading(true)}>Open plan</Btn>}
        {answers !== '' && (
          <Btn title="Plans, writes and runs the suite in CI again, with your answers. Nothing else starts it." onClick={again} busyText="Starting…">
            Run again with my answers
          </Btn>
        )}
        {!job.seen && <Btn onClick={() => act(() => call('/agents/seen', { id: job.id }))}>Stop here</Btn>}
        <Btn look="primary" onClick={() => setShipping(true)}>
          Ship…
        </Btn>
      </div>
      {reading && <PlanSheet job={job} onClose={() => setReading(false)} />}
      {shipping && <ShipSheet project={project} job={job} act={act} onClose={() => setShipping(false)} />}
    </section>
  )
}

const Shipped = ({ job, jobs }: { job: JobView; jobs: readonly JobView[] }) => {
  const ship = parseE2eShip(job.result)
  if (!ship) return null
  const comment = jobs.findLast((candidate) => candidate.kind === 'comment' && candidate.createdAt >= (job.finishedAt ?? job.createdAt))
  return (
    <section className="sf-card sf-e2e" aria-label="The E2E suite">
      <div className="sf-section-head">
        <h3>{ship.prUrl ? `E2E suite: draft PR #${prNumberOf(ship.prUrl)} in ${E2E_REPO}` : `E2E suite on ${ship.branch || 'its branch'}, pushed, no PR`}</h3>
        <span className="sf-muted">{timeAgo(job.finishedAt ?? job.createdAt)}</span>
      </div>
      <span className="sf-muted">{[ship.lane ? `CI lane ${ship.lane}${ship.trigger === 'dispatch' ? ' (dispatch only)' : ''}` : 'no CI lane', comment ? `comment on the ticket: ${comment.summary}` : ''].filter(Boolean).join(' · ')}</span>
      {ship.secrets.length > 0 && <Problem>{`The lane needs repo secrets that could not be confirmed: ${ship.secrets.join(', ')}. Create them by hand before its first run.`}</Problem>}
      <div className="sf-card-actions">
        {ship.runUrl && (
          <a className="sf-btn ghost" href={ship.runUrl} target="_blank" rel="noreferrer">
            CI run
          </a>
        )}
        {ship.prUrl && (
          <a className="sf-btn" href={ship.prUrl} target="_blank" rel="noreferrer">
            Open the PR
          </a>
        )}
      </div>
    </section>
  )
}

export const FeatureE2e = ({ project, jobs, channel, act, saved }: { project: string; jobs: readonly JobView[]; channel: string | null; act: Act; saved: () => Promise<void> }) => {
  const flow = e2eFlowOf(jobs, project)
  if (!flow) return null
  const { job } = flow
  if (flow.phase === 'working' || flow.phase === 'failed' || flow.phase === 'stopped')
    return (
      <section className="sf-card sf-e2e" aria-label="Feature E2E">
        <div className="sf-section-head">
          <h3>{job.title}</h3>
          <span className="sf-muted">{flow.phase === 'working' ? (job.state === 'queued' ? 'waiting for its turn' : (job.steps?.find((step) => step.state === 'now')?.label ?? 'working…')) : job.summary}</span>
        </div>
        {flow.phase === 'working' && <p className="sf-muted">Plans, writes and runs the suite in CI on demo, then stops at the results. Nothing goes to main, Linear or Slack until you say so there.</p>}
        <div className="sf-card-actions">
          <Btn look="ghost" onClick={() => openRun(`job:${job.id}`)}>
            {flow.phase === 'working' ? 'Watch' : 'Details'}
          </Btn>
          {flow.phase === 'working' ? <StopRun id={`job:${job.id}`} onStopped={saved} /> : <Btn onClick={() => act(() => call('/agents/retry', { id: job.id }))}>Retry</Btn>}
        </div>
      </section>
    )
  if (flow.phase === 'gate-b') return <GateB project={project} job={job} jobs={jobs} channel={channel} act={act} />
  return <Shipped job={job} jobs={jobs} />
}
