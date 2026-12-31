import { useState } from 'react'
import { type JobView, requestJob } from '../../api'
import { bugSubject, isTestRepo, mediaUrl } from '../../hub/devtest'
import type { JobRequest } from '../../hub/jobs'
import { E2E_REPO, type E2eBug, type E2eCase, e2eBugTicket, e2eBugView, type E2eBugView, type E2eFix, e2eFixRequest, e2eFlowOf, e2eMachineNeed, e2ePrOf, type E2eReadiness, e2eStartInput, e2eStartNeeds, type E2eStartNeeds, type E2eTarget, e2eTargetOf, isE2eKind, parseE2eRun, parseE2eShip, prNumberOf, type TestidAsk, type Verdict } from '../../hub/featureE2e'
import type { Rollout, BugTicket } from '../../hub/automation'
import { e2eHeadline, type E2eProgress, e2eProgressOf, e2eSettled, withoutE2eTag } from '../../hub/e2eProgress'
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

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`
const minutes = (from: string | null, to: string | null) => (from && to ? Math.max(1, Math.round((Date.parse(to) - Date.parse(from)) / 60_000)) : 0)
const took = (job: JobView) => {
  const spent = minutes(job.startedAt, job.finishedAt)
  return spent >= 60 ? `${Math.floor(spent / 60)}h ${String(spent % 60).padStart(2, '0')}m` : spent > 0 ? `${spent} min` : ''
}

export const RUN_ROW = { title: 'End-to-end tests of the feature', detail: 'tests that stay in playwright-e2e · opens a draft PR with all of them · runs them in CI on demo · stops at the results · about 2 to 4 hours' }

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
  return { start, sheet, blocked: prs.length === 0 ? 'The project has no pull request yet' : working ? 'Claude still works on the end-to-end tests of this project' : null }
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
      title={`End-to-end tests of the feature · ${project}`}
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
    <Sheet title={plan.data?.file ?? 'The plan of the end-to-end tests'} wide onClose={onClose} actions={<Btn onClick={onClose}>Done</Btn>}>
      {plan.data?.text ? <MarkdownDoc text={plan.data.text} /> : <span className="sf-muted">{plan.error ?? (plan.data ? 'The plan is not on the machine any more. Run the tests again to get a new one.' : 'Reading the plan from the machine…')}</span>}
    </Sheet>
  )
}

// What you type is the answer: it is kept in this browser as you type and goes with Run again with my answers.
const Question = ({ item, question, onAnswer }: { item: string; question: string; onAnswer: () => void }) => {
  const [answering, setAnswering] = useState(() => readKept(item, `e2e-answer:${question}`) !== '')
  const [answer, setAnswer] = useKept(item, `e2e-answer:${question}`, '')
  return (
    <li className="sf-e2e-question">
      <p>{question}</p>
      {answering && <textarea rows={2} aria-label={`Your answer to: ${question}`} value={answer} onChange={(event) => (setAnswer(event.target.value), onAnswer())} placeholder="Claude gets it when you press Run again with my answers" />}
      <div className="sf-card-actions">
        {!answering && <Btn onClick={() => setAnswering(true)}>Answer…</Btn>}
        {answer.trim() !== '' && <Pill tone="done">Answered</Pill>}
      </div>
    </li>
  )
}

const answeredOf = (item: string, questions: readonly string[]) => questions.map((question) => [question, readKept(item, `e2e-answer:${question}`).trim()] as const).filter(([, answer]) => answer)

const answersOf = (answered: ReturnType<typeof answeredOf>) => answered.map(([question, answer], at) => `${at + 1}. ${question}\n   ${answer}`).join('\n')

const isAsked = (job: JobView, index: number) => Array.isArray(job.result?.requested) && job.result.requested.includes(index)

const Testid = ({ ask: request, index, job, act }: { ask: TestidAsk; index: number; job: JobView; act: Act }) => {
  const requested = isAsked(job, index)
  return (
    <Row
      title={`${request.element}${request.surface ? ` · ${request.surface}` : ''}`}
      detail={`${request.tcs.join(', ') || 'no test case'} cannot run${request.enumName ? ` · ${request.enumName}` : ''}`}
      actions={
        request.pr ? (
          <Btn disabled={requested} title="Adds a request to the PR's review. It goes out with your next Send review there; Claude does not change the product code here." onClick={() => act(() => call('/e2e/testid', { job: job.id, index }))}>
            {requested ? `Asked on #${request.pr.split('#')[1]}` : `Ask on #${request.pr.split('#')[1]}`}
          </Btn>
        ) : (
          <span className="sf-muted">no pull request named</span>
        )
      }
    />
  )
}

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error))

const FixState = ({ fix }: { fix: E2eFix }) => {
  if (fix.state === 'starting') return <span className="sf-muted">fix starting…</span>
  if (fix.state === 'fixing') return <span className="sf-muted">fixing…</span>
  if (fix.state === 'pr' || fix.state === 'merged') return <a className="sf-btn ghost" href={fix.href}>{`fix PR #${fix.number}`}</a>
  return null
}

const BugRow = ({ project, job, bug, view, progress, act }: { project: string; job: JobView; bug: E2eBug; view: E2eBugView; progress: E2eProgress; act: Act }) => {
  const [editing, setEditing] = useState(false)
  const [sending, setSending] = useState<'file' | 'fix' | null>(null)
  const [failure, setFailure] = useState('')
  const request = e2eBugTicket(bug, job.id)
  const pictures = bug.media.length + bug.steps.filter((step) => step.media).length
  // Shown at once and kept until the job list has the job; a refused request is said on the row.
  const send = async (what: 'file' | 'fix', ask: JobRequest) => {
    setFailure('')
    setSending(what)
    try {
      await act(() => requestJob(project, ask))
    } catch (error) {
      setFailure(messageOf(error))
    } finally {
      setSending(null)
    }
  }
  const fix = view.state === 'filed' ? view.fix : null
  const said = failure || (view.state === 'open' ? view.failure : fix?.state === 'failed' ? fix.why : '')
  const fixIt = (label: string, ask: JobRequest) => (
    <Btn title="Creates the bug ticket in Linear if there is none yet, then Claude opens a draft pull request with the fix" onClick={() => send('fix', ask)}>
      {label}
    </Btn>
  )
  return (
    <>
      <Row
        lead={<Pill tone={progress.tone}>{progress.pill}</Pill>}
        title={`${bug.tc} ${withoutE2eTag(bug.title)}`}
        detail={progress.line || [bug.reproduced && `reproduced ${bug.reproduced}`, pictures > 0 && plural(pictures, 'picture'), bug.summary].filter(Boolean).join(' · ')}
        why={said && <span className="sf-e2e-failed" role="alert">{said}</span>}
        actions={
          sending === 'file' || (view.state === 'filing' && !view.fix) ? (
            <span className="sf-muted">creating the ticket…</span>
          ) : sending === 'fix' || (view.state === 'filing' && view.fix) ? (
            <span className="sf-muted">{view.state === 'filed' ? 'starting the fix…' : 'creating the ticket, then fixing…'}</span>
          ) : view.state === 'filed' ? (
            <>
              <a className="sf-btn ghost" href={view.url} target="_blank" rel="noreferrer">
                {view.id}
              </a>
              {view.fix.state === 'none' || view.fix.state === 'failed' ? fixIt(view.fix.state === 'failed' ? 'Fix again' : 'Fix it', e2eFixRequest(view.id, bug)) : <FixState fix={view.fix} />}
            </>
          ) : view.state === 'dropped' ? (
            null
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
              <Btn title="Claude creates one ticket in Linear, with the pictures" onClick={() => send('file', request)}>
                {said ? 'Create the ticket again' : 'Create the ticket'}
              </Btn>
              {fixIt('Fix it', e2eBugTicket(bug, job.id, 'fix'))}
            </>
          )
        }
      />
      {editing && view.state === 'open' && <BugEdit project={project} keep={`job:${job.id}`} request={request} act={act} onClose={() => setEditing(false)} />}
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
      title="Edit the bug before the ticket is created"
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

const VERDICT: Record<Verdict, { word: string; tone: 'done' | 'stopped' | 'waiting' | 'you' }> = {
  pass: { word: 'passed', tone: 'done' },
  'product bug': { word: 'product bug', tone: 'stopped' },
  'test bug': { word: 'test problem', tone: 'you' },
  env: { word: 'demo problem', tone: 'you' },
  flaky: { word: 'sometimes fails', tone: 'waiting' },
  'spec question': { word: 'question', tone: 'you' },
  blocked: { word: 'not run', tone: 'waiting' },
}

const TestCases = ({ cases }: { cases: readonly E2eCase[] }) => {
  const counts = Object.entries(VERDICT).flatMap(([verdict, { word }]) => {
    const count = cases.filter((one) => one.verdict === verdict).length
    return count > 0 ? [`${count} ${word}`] : []
  })
  return (
    <details>
      <summary>
        {plural(cases.length, 'test case')} · <span className="sf-muted">{counts.join(' · ')}</span>
      </summary>
      <ul className="sf-group" aria-label="The test cases">
        {cases.map((one) => (
          <Row key={one.id} lead={<Pill tone={VERDICT[one.verdict].tone}>{VERDICT[one.verdict].word}</Pill>} title={`${one.id} ${one.title}`} detail={one.note} />
        ))}
      </ul>
    </details>
  )
}

const DraftLink = ({ url }: { url: string }) => (
  <a className="sf-btn" href={url} target="_blank" rel="noreferrer">
    Draft PR #{prNumberOf(url)}
  </a>
)

const ShipSheet = ({ project, job, act, onClose }: { project: string; job: JobView; act: Act; onClose: () => void }) => {
  const run = parseE2eRun(job.result)
  const draft = e2ePrOf(job)
  const [pr, setPr] = useState(true)
  const [ci, setCi] = useState(true)
  const [comment, setComment] = useState(true)
  const ship = () => act(() => requestJob(project, { kind: 'e2e-ship', subject: project, input: { from: job.id, pr: pr ? 'yes' : 'no', ci: ci ? 'yes' : 'no', comment: pr && comment ? 'yes' : 'no' } })).then(onClose)
  return (
    <Sheet
      title={draft ? 'Finish the tests' : 'Send the tests out'}
      onClose={onClose}
      actions={
        <>
          <Btn onClick={onClose}>Cancel</Btn>
          <Btn look="primary" onClick={ship} busyText="Starting…">
            {draft ? 'Finish' : 'Send out'}
          </Btn>
        </>
      }
    >
      <span>{draft ? `The tests ran, and draft PR #${prNumberOf(draft)} has all of them. No test runs again here. This is the last step before you merge that PR.` : 'The tests ran. No test runs again here. This puts them in a PR.'}</span>
      <span className="sf-muted">{[job.input.branch ? `${job.input.branch} (already pushed)` : '', run?.spec, run ? plural(run.cases.length, 'case') : ''].filter(Boolean).join(' · ')}</span>
      <fieldset className="sf-choices" aria-label="What goes out">
        {!draft && (
          <label>
            <input type="checkbox" checked={pr} onChange={(event) => setPr(event.target.checked)} />
            <span>Open a draft PR in playwright-e2e</span>
            <span className="sf-muted">with what failed and why, and the link of the CI run</span>
          </label>
        )}
        <label>
          <input type="checkbox" checked={ci} onChange={(event) => setCi(event.target.checked)} />
          <span>Keep a way to run these tests again later</span>
          <span className="sf-muted">leaves a CI file: anyone can start all of them on GitHub, for example after a change to the feature. They never start by themselves. One short test of the main flow also joins the nightly run, when one fits. Off: the tests stay in the repo, but CI cannot run them.</span>
        </label>
        <label>
          <input type="checkbox" checked={pr && comment} disabled={!pr} onChange={(event) => setComment(event.target.checked)} />
          <span>Comment on {project}</span>
          <span className="sf-muted">one comment on the ticket with the links of the PR, the CI run and the bugs</span>
        </label>
      </fieldset>
    </Sheet>
  )
}

const GateB = ({ project, job, jobs, merged, rollouts, tracked, act }: { project: string; job: JobView; jobs: readonly JobView[]; merged: readonly number[]; rollouts: readonly Rollout[]; tracked: readonly BugTicket[]; act: Act }) => {
  const run = parseE2eRun(job.result)
  const [shipping, setShipping] = useState(false)
  const [reading, setReading] = useState(false)
  const keep = `job:${job.id}`
  const questions = [...new Set([...(run?.plan?.questions ?? []), ...(run?.questions ?? [])])]
  const [, setAnswers] = useState(0)
  const [kept, setKept] = useKept(keep, 'e2e-open', '')
  if (!run) return null
  const testids = run.plan?.testids ?? []
  const answered = answeredOf(keep, questions)
  const answers = answersOf(answered)
  const again = () => act(() => requestJob(project, { kind: 'e2e-run', subject: project, input: { from: job.id, answers } }))
  const branch = job.input.branch || 'its branch'
  const draft = e2ePrOf(job)
  const bugs = run.bugs.map((bug) => {
    const view = e2eBugView({ title: bug.title, dismissed: job.dismissed ?? [], jobs, merged, now: Date.now() })
    return { bug, view, progress: e2eProgressOf({ view, rollouts, jobs, bugs: tracked }) }
  })
  const stages = bugs.map(({ progress }) => progress.stage)
  const canFix = bugs.some(({ view, progress }) => progress.stage === 'open' && (view.state !== 'filed' || view.fix.state === 'none' || view.fix.state === 'failed'))
  const isEarly = stages.some((stage) => stage === 'open' || stage === 'fixing' || stage === 'merged')
  const unasked = testids.filter((testid, index) => testid.pr && !isAsked(job, index))
  const isSettled = e2eSettled({ run, bugs, asks: questions.length + unasked.length, stopped: Boolean(job.seen) })
  const finish = (
    <Btn look={isEarly ? undefined : 'primary'} title={`The last step: ${draft ? '' : 'a draft PR, '}a CI file to run the tests again later, and a comment on ${project}. You choose which. It does not fix bugs.`} onClick={() => setShipping(true)}>
      {draft ? 'Finish…' : 'Send out…'}
    </Btn>
  )
  const shipSheet = shipping && <ShipSheet project={project} job={job} act={act} onClose={() => setShipping(false)} />
  if (isSettled && kept !== 'yes')
    return (
      <section className="sf-card sf-e2e sf-e2e-line" aria-label="The results of the end-to-end tests">
        <h3>End-to-end tests: {e2eHeadline(run, stages)}</h3>
        <div className="sf-card-actions">
          {draft && <DraftLink url={draft} />}
          <Btn look="ghost" title="Show the test cases, the bugs and the plan" onClick={() => setKept('yes')}>
            Show
          </Btn>
          {finish}
        </div>
        {shipSheet}
      </section>
    )
  return (
    <section className="sf-card sf-e2e" aria-label="The results of the end-to-end tests">
      <div className="sf-section-head">
        <h3>
          End-to-end tests: {e2eHeadline(run, stages)}
        </h3>
        <div className="sf-right">
          <span className="sf-muted">{took(job)}</span>
          {isSettled && (
            <Btn look="ghost" onClick={() => setKept('')}>
              Hide
            </Btn>
          )}
        </div>
      </div>
      <div className="sf-e2e-ci">
        {run.ciUrl ? (
          <>
            <b>Ran in CI (on GitHub, not on a computer of yours):</b>{' '}
            <a href={run.ciUrl} target="_blank" rel="noreferrer">
              {run.ciUrl.replace('https://github.com/', '')}
            </a>
            {run.ciRuns.length > 1 && <span className="sf-muted"> · {plural(run.ciRuns.length, 'CI run')} in all</span>}
          </>
        ) : (
          <Problem>No CI run link in the answer: nothing shows that the tests ran in CI. Look at the whole answer under Open.</Problem>
        )}
      </div>
      {run.cases.length > 0 && <TestCases cases={run.cases} />}
      {canFix && <span className="sf-muted">Create the ticket makes a bug ticket in Linear. Fix it does that too, and Claude opens a draft PR with the fix.</span>}
      {(run.bugs.length > 0 || run.flakyCases.length > 0) && (
        <ul className="sf-group">
          {bugs.map(({ bug, view, progress }) => (
            <BugRow key={bug.title} project={project} job={job} bug={bug} view={view} progress={progress} act={act} />
          ))}
          {run.flakyCases.map((flaky) => (
            <Row key={`${flaky.tc}${flaky.title}`} lead={<Pill tone="waiting">sometimes fails</Pill>} title={`${flaky.tc} ${flaky.title}`} detail={flaky.note || 'kept, with a note to try again'} actions={<Btn look="ghost" onClick={() => openRun(`job:${job.id}`)}>Open</Btn>} />
          ))}
        </ul>
      )}
      {testids.length > 0 && (
        <>
          <span className="sf-muted">Some tests need a mark in the product code to find a button or a field. Ask for it on the PR; Claude does not change the product code here.</span>
          <ul className="sf-group">
            {testids.map((testid, index) => (
              <Testid key={`${testid.element}-${index}`} ask={testid} index={index} job={job} act={act} />
            ))}
          </ul>
        </>
      )}
      {questions.length > 0 && (
        <>
          <b>
            Claude asks ({questions.length}
            {answered.length > 0 ? ` · ${answered.length} answered` : ''}):
          </b>
          <ol className="sf-e2e-questions">
            {questions.map((question) => (
              <Question key={question} item={keep} question={question} onAnswer={() => setAnswers((times) => times + 1)} />
            ))}
          </ol>
        </>
      )}
      <div className="sf-card-actions">
        <span className="sf-muted">{`The tests ran${draft ? ' and are in the draft PR' : ''}.${isEarly ? ' A test of a bug fails until its fix is on demo.' : ''}`}</span>
        {draft && <DraftLink url={draft} />}
        {run.plan?.plan && <Btn onClick={() => setReading(true)}>Open plan</Btn>}
        {answers !== '' && (
          <Btn title="Claude plans, writes and runs the tests in CI again, with your answers. Only this button starts it." onClick={again} busyText="Starting…">
            Run again with my answers
          </Btn>
        )}
        {!job.seen && <Btn look="ghost" title={`Nothing else happens. The tests stay ${draft ? `in draft PR #${prNumberOf(draft)}` : `on the branch ${branch}`}, and you can go on later.`} onClick={() => act(() => call('/agents/seen', { id: job.id }))}>Stop here</Btn>}
        {finish}
      </div>
      {reading && <PlanSheet job={job} onClose={() => setReading(false)} />}
      {shipSheet}
    </section>
  )
}

const Shipped = ({ job, jobs }: { job: JobView; jobs: readonly JobView[] }) => {
  const ship = parseE2eShip(job.result)
  if (!ship) return null
  const comment = jobs.findLast((candidate) => candidate.kind === 'comment' && candidate.createdAt >= (job.finishedAt ?? job.createdAt))
  return (
    <section className="sf-card sf-e2e" aria-label="The end-to-end tests">
      <div className="sf-section-head">
        <h3>{ship.prUrl ? `End-to-end tests: draft PR #${prNumberOf(ship.prUrl)} in ${E2E_REPO}` : `End-to-end tests on ${ship.branch || 'its branch'}, pushed, no PR`}</h3>
        <span className="sf-muted">{timeAgo(job.finishedAt ?? job.createdAt)}</span>
      </div>
      <span className="sf-muted">{[ship.lane ? `CI runs them as ${ship.lane}${ship.trigger === 'dispatch' ? ', only when somebody starts them' : ''}` : 'No CI file: CI cannot run them again', comment ? `comment on the ticket: ${comment.summary}` : ''].filter(Boolean).join(' · ')}</span>
      {ship.secrets.length > 0 && <Problem>{`CI needs secrets that Claude could not check: ${ship.secrets.join(', ')}. Create them yourself before the first run.`}</Problem>}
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

export const FeatureE2e = ({ project, jobs, merged, rollouts, tracked, act, saved }: { project: string; jobs: readonly JobView[]; merged: readonly number[]; rollouts: readonly Rollout[]; tracked: readonly BugTicket[]; act: Act; saved: () => Promise<void> }) => {
  const flow = e2eFlowOf(jobs, project)
  if (!flow) return null
  const { job } = flow
  if (flow.phase === 'working' || flow.phase === 'failed' || flow.phase === 'stopped')
    return (
      <section className="sf-card sf-e2e" aria-label="End-to-end tests of the feature">
        <div className="sf-section-head">
          <h3>{job.title}</h3>
          <span className="sf-muted">{flow.phase === 'working' ? (job.state === 'queued' ? 'waiting for its turn' : (job.steps?.find((step) => step.state === 'now')?.label ?? 'working…')) : job.summary}</span>
        </div>
        {flow.phase === 'working' && <p className="sf-muted">Claude plans and writes the tests, opens a draft PR with all of them, and runs them in CI on demo. Then it stops at the results. Nothing goes to main, Linear or Slack until you say so there.</p>}
        <div className="sf-card-actions">
          <Btn look="ghost" onClick={() => openRun(`job:${job.id}`)}>
            {flow.phase === 'working' ? 'Watch' : 'Details'}
          </Btn>
          {e2ePrOf(job) && <DraftLink url={e2ePrOf(job)} />}
          {flow.phase === 'working' ? <StopRun id={`job:${job.id}`} onStopped={saved} /> : <Btn onClick={() => act(() => call('/agents/retry', { id: job.id }))}>Try again</Btn>}
        </div>
      </section>
    )
  if (flow.phase === 'gate-b') return <GateB project={project} job={job} jobs={jobs} merged={merged} rollouts={rollouts} tracked={tracked} act={act} />
  return <Shipped job={job} jobs={jobs} />
}
