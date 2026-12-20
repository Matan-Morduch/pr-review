import { useState } from 'react'
import { type JobView, requestJob } from '../../api'
import { bugOutcome, bugSubject, isTestRepo, mediaUrl } from '../../hub/devtest'
import { askSubject } from '../../hub/devtestQuestions'
import { E2E_REPO, type E2eBug, e2eBugTicket, e2eFlowOf, e2eTargetOf, type E2eReadiness, parseE2ePlan, parseE2eRun, parseE2eShip, prNumberOf, type TestidAsk } from '../../hub/featureE2e'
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

export const RUN_ROW = { title: 'Feature E2E suite', detail: 'lasting Playwright suite in playwright-e2e · asks you 3 times · ~2–4 h · runs in CI on demo' }

/* ---------- the start sheet ---------- */

interface Machines {
  machines: { id: string; name: string }[]
  defaultMachine: string
}

export const E2eStart = ({ project, item, rows, design, rollouts, jobs, act, onClose }: { project: string; item: string; rows: readonly StackRow[]; design: string | null; rollouts: readonly Pick<Rollout, 'number' | 'state'>[]; jobs: readonly JobView[]; act: Act; onClose: () => void }) => {
  const prs = rows.filter((row) => row.kind === 'pr' && row.repo !== null && row.number !== null && !isTestRepo(row.repo))
  const lastMerge = prs.map((row) => row.mergedAt ?? '').sort().at(-1) ?? ''
  const devtest = jobs.findLast((job) => job.kind === 'devtest' && !job.input.scope && job.state === 'done' && !job.stopped)
  const target = e2eTargetOf({ prs: prs.map((row) => ({ number: row.number ?? 0, merged: row.status === 'merged' })), onDemo: rollouts.filter((rollout) => rollout.state === 'on-demo').map((rollout) => rollout.number), testedAfterMerge: Boolean(devtest && lastMerge && (devtest.startedAt ?? devtest.createdAt) > lastMerge) })
  const [changing, setChanging] = useState(!target.known)
  const [url, setUrl] = useKept(item, 'e2e:target', target.url)
  const [api, setApi] = useKept(item, 'e2e:api', '')
  const [link, setLink] = useKept(item, 'e2e:design', design ?? '')
  const [through, setThrough] = useKept(item, 'e2e:through', 'plan')
  const machines = useResource<Machines>('/machines')
  const [machine, setMachine] = useKept(item, 'e2e:machine', '')
  const readinessUrl = `/e2e/readiness?ticket=${encodeURIComponent(project)}&machine=${encodeURIComponent(machine)}`
  const ready = useResource<E2eReadiness & { machine: string }>(readinessUrl, 5 * 60_000)
  const nameOf = (id: string) => machines.data?.machines.find((option) => option.id === id)?.name ?? id
  const [failure, setFailure] = useState<string | null>(null)
  const devtestRuns = jobs.some((job) => job.kind === 'devtest' && (job.state === 'running' || job.state === 'queued'))
  const start = async () => {
    setFailure(null)
    const input = { target: changing ? url.trim() : target.url, ...(changing && api.trim() ? { api: api.trim() } : {}), why: changing ? 'given by Matan in the start sheet' : target.why, prs: prs.map((row) => `${row.repo}#${row.number}`).join(' '), ...(link.trim() ? { design: link.trim() } : {}), ...(machine ? { machine } : {}) }
    try {
      await act(() => requestJob(project, through === 'triage' ? { kind: 'e2e-run', subject: project, input: { ...input, withPlan: 'yes' } } : { kind: 'e2e-plan', subject: project, input }))
      for (const what of ['target', 'api', 'design', 'through', 'machine']) saveKept(item, `e2e:${what}`, '')
      onClose()
    } catch (error) {
      setFailure(error instanceof Error ? error.message : String(error))
    }
  }
  const notReady = ready.data && !ready.data.ready ? `not ready: ${ready.data.problems.join(', ')}` : null
  return (
    <Sheet
      title={`Feature E2E suite · ${project}`}
      onClose={onClose}
      wide
      focusField={false}
      actions={
        <>
          <Btn onClick={onClose}>Cancel</Btn>
          <Btn look="primary" disabled={!ready.data?.ready || prs.length === 0 || (changing && !url.trim())} onClick={start} busyText="Starting…">
            {through === 'triage' ? 'Start: plan, write and run' : 'Start planning'}
          </Btn>
        </>
      }
    >
      <ul className="sf-group sf-e2e-start" aria-label="What the suite starts from">
        <Row
          title="Target"
          detail={changing ? 'Where the build under test runs' : `${target.url.replace('https://', '')}: ${target.why}`}
          actions={!changing && <Btn look="ghost" onClick={() => setChanging(true)}>Change</Btn>}
        />
        {changing && (
          <li className="sf-e2e-fields">
            {!target.known && <span className="sf-muted">The app does not know that the feature is on demo ({target.why}). Name the environment that has the build: an https address CI can reach.</span>}
            <label className="sf-field">
              <span>Address of the app</span>
              <input value={url} onChange={(event) => setUrl(event.target.value)} placeholder="https://demo.anchor-hq.io" />
            </label>
            <label className="sf-field">
              <span>API address (only when it is not demo)</span>
              <input value={api} onChange={(event) => setApi(event.target.value)} placeholder="https://api.example" />
            </label>
          </li>
        )}
        <Row title="Code to read" detail={prs.length > 0 ? `the project's ${plural(prs.length, 'PR')}, passed by number: ${prs.map((row) => `#${row.number}`).join(', ')}` : 'the project has no pull request yet'} />
        <li className="sf-e2e-fields">
          <label className="sf-field">
            <span>Design handoff {design ? '(found on the project)' : '(none known: the skill looks on the ticket and its parent)'}</span>
            <input value={link} onChange={(event) => setLink(event.target.value)} placeholder="https://claude.ai/artifact/…" />
          </label>
        </li>
        <li className="sf-e2e-fields">
          <label className="sf-field">
            <span>Machine</span>
            <select value={machine} onChange={(event) => setMachine(event.target.value)}>
              <option value="">The project's machine, or the least busy ready one</option>
              {(machines.data?.machines ?? []).map((option) => (
                <option key={option.id} value={option.id}>
                  {option.name}
                </option>
              ))}
            </select>
          </label>
          <span className={notReady ? 'sf-e2e-not-ready' : 'sf-muted'} role="status">
            {ready.data ? `${nameOf(ready.data.machine)} ${notReady ?? `ready: claude, the plugin (${ready.data.command}), its worktree folder, and gh can push to playwright-e2e and run its workflows. No browser runs there: the tests run in CI.`}` : ready.error ? `not ready: ${ready.error}` : 'checking the machines…'}
          </span>
          {notReady && (
            <Btn look="ghost" onClick={() => call(`${readinessUrl}&fresh=1`).then(ready.reload)}>
              Check again
            </Btn>
          )}
        </li>
      </ul>
      <fieldset className="sf-choices" aria-label="Where it stops">
        <label>
          <input type="radio" name="e2e-through" checked={through !== 'triage'} onChange={() => setThrough('plan')} />
          <span>Plan only</span>
          <span className="sf-muted">Stops after the plan (gate A), the default. You read it, answer its questions, then press Write and run the tests.</span>
        </label>
        <label>
          <input type="radio" name="e2e-through" checked={through === 'triage'} onChange={() => setThrough('triage')} />
          <span>Through triage</span>
          <span className="sf-muted">Gate A is waived: one job plans, writes and runs the specs, and stops at the bugs (gate B).</span>
        </label>
      </fieldset>
      {devtestRuns && <p className="sf-muted">A dev test of this project is running too. Both use demo; fixture data is separate, and each has its own worktree.</p>}
      <p className="sf-muted">The tests run only in CI on demo, never on a machine. Write and run pushes the suite's qa/ branch and runs it there; nothing goes to main, Linear or Slack until you say so at a gate.</p>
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

const Question = ({ item, question, jobs, channel, act, project }: { item: string; question: string; jobs: readonly JobView[]; channel: string | null; act: Act; project: string }) => {
  const [answering, setAnswering] = useState(() => readKept(item, `e2e-answer:${question}`) !== '')
  const [answer, setAnswer] = useKept(item, `e2e-answer:${question}`, '')
  const sent = asked(question, jobs)
  return (
    <li className="sf-e2e-question">
      <p>{question}</p>
      {answering && <textarea rows={2} aria-label={`Your answer to: ${question}`} value={answer} onChange={(event) => setAnswer(event.target.value)} placeholder="Goes to the next job with Write and run the tests" />}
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

const GateA = ({ project, item, job, jobs, channel, act }: { project: string; item: string; job: JobView; jobs: readonly JobView[]; channel: string | null; act: Act }) => {
  const plan = parseE2ePlan(job.result)
  const [reading, setReading] = useState(false)
  if (!plan) return null
  const goOn = () => act(() => requestJob(project, { kind: 'e2e-run', subject: project, input: { from: job.id, answers: answersOf(item, plan.questions) } }))
  return (
    <section className="sf-card sf-e2e" aria-label="Gate A: the E2E plan">
      <div className="sf-section-head">
        <h3>E2E plan ready</h3>
        <span className="sf-muted">
          {[plural(plan.cases, 'case'), plural(plan.fixtureGroups, 'fixture group'), plan.fullRunMinutes > 0 ? `~${plan.fullRunMinutes} min a full run` : ''].filter(Boolean).join(' · ')}
        </span>
      </div>
      {job.seen && <p className="sf-muted">Parked. The plan stays in the worktree; you can still go on.</p>}
      <table className="sf-e2e-table">
        <thead>
          <tr>
            <th>Suite</th>
            <th>Cases</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {plan.suites.map((suite) => (
            <tr key={suite.name}>
              <td>{suite.name}</td>
              <td>{suite.cases}</td>
              <td className="sf-muted">{suite.blocked > 0 ? `${suite.blocked} blocked: no testid` : suite.verified ? 'selectors verified' : 'not all selectors verified'}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {plan.testids.length > 0 && (
        <>
          <span className="sf-muted">Blocked testids become a request on the feature PR's review, not an edit by this job.</span>
          <ul className="sf-group">
            {plan.testids.map((testid, index) => (
              <Testid key={`${testid.element}-${index}`} ask={testid} index={index} job={job} act={act} />
            ))}
          </ul>
        </>
      )}
      {plan.questions.length > 0 && (
        <>
          <b>Claude asks ({plan.questions.length}):</b>
          <ol className="sf-e2e-questions">
            {plan.questions.map((question) => (
              <Question key={question} item={item} question={question} jobs={jobs} channel={channel} act={act} project={project} />
            ))}
          </ol>
        </>
      )}
      {plan.unverified.length > 0 && <span className="sf-muted">Not verified live: {plan.unverified.join('; ')}</span>}
      <div className="sf-card-actions">
        {plan.plan && <Btn onClick={() => setReading(true)}>Open plan</Btn>}
        {!job.seen && <Btn onClick={() => act(() => call('/agents/seen', { id: job.id }))}>Stop here</Btn>}
        <Btn look="primary" onClick={goOn} busyText="Starting…">
          Write and run the tests
        </Btn>
      </div>
      {reading && <PlanSheet job={job} onClose={() => setReading(false)} />}
    </section>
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
  if (!run) return null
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
      {run.questions.length > 0 && (
        <ol className="sf-e2e-questions">
          {run.questions.map((question) => (
            <Question key={question} item={`job:${job.id}`} question={question} jobs={jobs} channel={channel} act={act} project={project} />
          ))}
        </ol>
      )}
      <div className="sf-card-actions">
        <span className="sf-muted">After the bugs:</span>
        {!job.seen && <Btn onClick={() => act(() => call('/agents/seen', { id: job.id }))}>Stop here</Btn>}
        <Btn look="primary" onClick={() => setShipping(true)}>
          Ship…
        </Btn>
      </div>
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

export const FeatureE2e = ({ project, item, jobs, channel, act, saved }: { project: string; item: string; jobs: readonly JobView[]; channel: string | null; act: Act; saved: () => Promise<void> }) => {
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
        <div className="sf-card-actions">
          <Btn look="ghost" onClick={() => openRun(`job:${job.id}`)}>
            {flow.phase === 'working' ? 'Watch' : 'Details'}
          </Btn>
          {flow.phase === 'working' ? <StopRun id={`job:${job.id}`} onStopped={saved} /> : <Btn onClick={() => act(() => call('/agents/retry', { id: job.id }))}>Retry</Btn>}
        </div>
      </section>
    )
  if (flow.phase === 'gate-a') return <GateA project={project} item={item} job={job} jobs={jobs} channel={channel} act={act} />
  if (flow.phase === 'gate-b') return <GateB project={project} job={job} jobs={jobs} channel={channel} act={act} />
  return <Shipped job={job} jobs={jobs} />
}
