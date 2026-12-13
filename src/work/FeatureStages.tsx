import { type ReactNode, useMemo, useState } from 'react'
import type { ClaudeRun, WorkView } from '../api'
import { ActionButton } from '../components/ActionButton'
import { AutomationPanel } from '../hub/AutomationPanel'
import { shortTitle, StatusDot } from '../hub/Chrome'
import { type HubPr, prLink, restackPlan, STATUS_ACTION, STATUS_LABEL } from '../hub/hub'
import { ProjectSide, RestackDialog, RestackRun, StatusBar } from '../hub/ProjectParts'
import { useHub } from '../hub/useHub'
import { useBuildRows } from './BuildPanel'
import { buildSummary } from './buildProgress'
import { reviewNext, stackOf, stackSummary } from './stack'
import { stackOrder } from './work'

const Fold = ({ title, summary, open, children }: { title: string; summary: string; open: boolean; children: ReactNode }) => (
  <details className="wk-panel wk-fold" open={open}>
    <summary>
      <b>{title}</b> <span className="muted">{summary}</span>
    </summary>
    <div className="wk-fold-body">{children}</div>
  </details>
)

const PrCells = ({ pr }: { pr: HubPr }) => (
  <>
    <a className="wk-stack-pr" href={prLink(pr)} title={pr.title}>
      <span className="hub-code">#{pr.number}</span>{' '}
      <span className={`hub-text-${pr.status}`}>{STATUS_LABEL[pr.status]}</span>
      {pr.detail && <span className="muted"> · {pr.detail}</span>}
      {pr.behindParent && <span className="hub-text-changed"> · behind its parent</span>}
      {pr.state === 'open' && !pr.draft && <span className="muted"> · ready for the team</span>}
    </a>
    {STATUS_ACTION[pr.status] ? (
      <a className="btn btn-sm" href={prLink(pr)}>
        {STATUS_ACTION[pr.status]}
      </a>
    ) : (
      <span />
    )}
  </>
)

export const FeatureStages = ({ item, run, buildView }: { item: WorkView; run: ClaudeRun | null; buildView: ReactNode }) => {
  const { hub, add, refresh } = useHub()
  const project = item.ticket ? (hub?.projects.find((candidate) => candidate.ticket === item.ticket) ?? null) : null
  const order = useMemo(() => (item.launch?.mode === 'stacked' ? stackOrder(item.slices, []) : item.slices), [item.launch?.mode, item.slices])
  const { rows } = useBuildRows(item, order, run)
  const { stack, others } = useMemo(() => stackOf(rows, project?.prs ?? []), [rows, project])
  const next = reviewNext(stack)
  const [restacking, setRestacking] = useState(false)
  const [runRef, setRunRef] = useState<string | null>(null)
  const behind = project ? restackPlan(project.prs).length : 0
  const mergeOrder = stack.flatMap((row) => (row.pr && row.pr.state === 'open' ? [row.id] : []))
  return (
    <>
      <Fold title="Build" summary={buildSummary(rows)} open={false}>
        {buildView}
      </Fold>
      {hub && !project && item.ticket && (
        <div className="banner">
          {item.ticket} is not on your Hub yet, so its pull requests are not tracked.{' '}
          <ActionButton className="link-button" onClick={() => add(item.ticket ?? '')}>
            Add it
          </ActionButton>
        </div>
      )}
      {!hub && <div className="muted">Loading the pull requests…</div>}
      {project && (
        <>
          {runRef && <RestackRun runRef={runRef} onDone={() => void refresh(true)} />}
          <section className="wk-panel wk-stack" aria-label="Stack">
            <div className="wk-build-head">
              <h2>Stack</h2>
              <span className="muted">{stackSummary(stack)}</span>
              <span className="file-spacer" />
              <button className={behind > 0 ? 'btn restack-go' : 'btn'} disabled={behind === 0 || runRef !== null} onClick={() => setRestacking(true)} title={behind > 0 ? 'Rebase the PRs one by one, bottom first, onto their updated or merged parent' : 'Every PR sits on top of its parent'}>
                {behind > 0 ? `Update the stack (${behind} PR${behind === 1 ? '' : 's'})…` : 'Stack is up to date'}
              </button>
              {next?.pr && (
                <a className="btn btn-primary" href={prLink(next.pr)}>
                  Review next: {next.id}
                </a>
              )}
            </div>
            <StatusBar prs={stack.flatMap((row) => (row.pr ? [row.pr] : []))} />
            <ol className="wk-stack-rows">
              {stack.map((row) => (
                <li key={row.id} className="wk-stack-row">
                  {row.pr ? <StatusDot status={row.pr.status} /> : <span />}
                  <span className="hub-code">{row.id}</span>
                  <span className="wk-stack-title">{row.title}</span>
                  {row.pr ? (
                    <PrCells pr={row.pr} />
                  ) : (
                    <>
                      <span className="muted">no pull request yet · {row.state}</span>
                      <span />
                    </>
                  )}
                </li>
              ))}
            </ol>
            {others.length > 0 && (
              <>
                <h3 className="group-title">Other pull requests of {item.ticket}</h3>
                <ol className="wk-stack-rows">
                  {others.map((pr) => (
                    <li key={pr.number} className="wk-stack-row">
                      <StatusDot status={pr.status} />
                      <span className="hub-code">{pr.bug ? 'bug' : 'PR'}</span>
                      <span className="wk-stack-title">{shortTitle(pr.title)}</span>
                      <PrCells pr={pr} />
                    </li>
                  ))}
                </ol>
              </>
            )}
          </section>
          <Fold title="Ship" summary={`${mergeOrder.length > 0 ? `merge order ${mergeOrder.join(' → ')}` : 'nothing open'}${behind > 0 ? ` · ${behind} behind ${behind === 1 ? 'its' : 'their'} parent` : ''}`} open={item.stage === 'ship'}>
            <div className="wk-ship">
              <ProjectSide project={project} onRestack={() => setRestacking(true)} />
            </div>
          </Fold>
          <Fold title="Verify" summary="dev test · check production · bugs · automation" open={item.stage === 'verify'}>
            <AutomationPanel ticket={project.ticket} prs={project.prs} teamPrs={project.teamPrs ?? []} ticketStates={Object.fromEntries(project.tickets.map((entry) => [entry.id, entry.state]))} />
          </Fold>
          {restacking && (
            <RestackDialog
              project={project}
              onClose={() => setRestacking(false)}
              onStarted={(ref) => {
                setRunRef(ref)
                setRestacking(false)
              }}
            />
          )}
        </>
      )}
    </>
  )
}
