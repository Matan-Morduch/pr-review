import { useState } from 'react'
import { call, useResource } from '../factory/shell/api'
import { placeLink } from '../factory/shell/routes'
import { go } from '../factory/shell/Shell'
import { Btn, Empty, Label, LinkBtn, Loading, Pill, Problem, Title, Trouble } from '../factory/ui/kit'
import { DeploySetup } from './DeploySetup'
import { DeploySheet } from './DeploySheet'
import { deployedAt, type DeployRecord, type DeployView, PRODUCTION_STATUS, prUrl, type ShownCommit, sinceText, ticketUrl, wouldFail } from './deployState'
import { LiveOutput } from './LiveOutput'
import './deploy.css'

export const useDeploy = () => useResource<DeployView>('/deploy', 60_000)

const at = (iso: string) => sinceText(iso, new Date())

export const CommitRow = ({ commit, repo }: { commit: ShownCommit; repo: string }) => (
  <li className={commit.yours ? 'sf-deploy-commit yours' : 'sf-deploy-commit'}>
    <div className="sf-deploy-commit-head">
      {commit.yours && (
        <a className="sf-pill you sf-deploy-yours" href={commit.yours.href} title={`Yours: ${commit.yours.name}`}>
          Yours · {commit.yours.name}
        </a>
      )}
      <span className="sf-deploy-title">{commit.title}</span>
    </div>
    <div className="sf-deploy-commit-facts sf-muted">
      <span>{commit.author}</span>
      {commit.tickets.map((ticket) => (
        <a key={ticket} href={ticketUrl(ticket)} target="_blank" rel="noreferrer">
          {ticket}
        </a>
      ))}
      {commit.pr !== null && (
        <a href={prUrl(repo, commit.pr)} target="_blank" rel="noreferrer">
          #{commit.pr}
        </a>
      )}
      <code>{commit.sha}</code>
    </div>
  </li>
)

const RESULT_WORDS: Record<DeployRecord['result'], string> = {
  running: 'Deploying',
  deployed: 'Deployed',
  nothing: 'Nothing to deploy',
  frozen: 'Not deployed: deploy freeze',
  failed: 'Failed',
  stopped: 'Stopped before deploying',
}
const RESULT_TONE = { running: 'moving', deployed: 'done', nothing: undefined, frozen: 'stopped', failed: 'stopped', stopped: 'stopped' } as const

const DeployResult = ({ record, since }: { record: DeployRecord; since: string | null }) => (
  <section className="sf-card sf-deploy-result" aria-label="Last deploy">
    <div className="sf-deploy-result-head">
      <Pill tone={RESULT_TONE[record.result]}>{RESULT_WORDS[record.result]}</Pill>
      <span>
        {record.commits.length} commit{record.commits.length === 1 ? '' : 's'} · “{record.message}”{record.force ? ' · --force' : ''} · {at(record.startedAt)} on {record.machine}
      </span>
    </div>
    {record.result === 'deployed' && (
      <p>
        {since ? `In production since ${at(since)}.` : 'Production gets it now.'} The servers may need some more minutes to start it, and the app does not see that. Follow it in{' '}
        <a href={PRODUCTION_STATUS} target="_blank" rel="noreferrer">
          #production-status
        </a>
        .
      </p>
    )}
    {record.untouched && (record.result === 'failed' || record.result === 'stopped') && (
      <p className="sf-deploy-untouched">
        <b>Nothing was deployed.</b> It stopped before it changed anything. Production is as it was, and nothing was posted to #production-updates.
      </p>
    )}
    {record.reason && <Problem>{record.reason}</Problem>}
    {record.warnings.map((warning) => (
      <p key={warning} className="sf-deploy-warning">
        {warning}
      </p>
    ))}
    {record.output && (
      <details>
        <summary>Details: what the deploy command printed</summary>
        <pre className="sf-deploy-output">{record.output}</pre>
      </details>
    )}
  </section>
)

const History = ({ deploys }: { deploys: DeployRecord[] }) =>
  deploys.length === 0 ? null : (
    <>
      <Label>Deploys from this app</Label>
      <ul className="sf-group sf-deploy-history">
        {deploys.map((record) => (
          <li key={record.id} className="sf-row">
            <Pill tone={RESULT_TONE[record.result]}>{RESULT_WORDS[record.result]}</Pill>
            <span>
              {at(record.startedAt)} · {record.commits.length} commit{record.commits.length === 1 ? '' : 's'}
              {record.force ? ' · --force' : ''} · by {record.by} on {record.machine}
              {record.untouched && record.result !== 'nothing' ? ' · nothing was deployed' : ''}
            </span>
          </li>
        ))}
      </ul>
    </>
  )

const Banners = ({ view }: { view: DeployView }) => (
  <>
    {view.freeze?.on && (
      <div className="sf-deploy-banner freeze" role="alert">
        <b>Deploy freeze is on.</b> Nobody can deploy to production until the freeze ends. Last checked at {at(view.freeze.at)}. Refresh checks again.
      </div>
    )}
    {view.ready && !view.ready.ok && (
      <div className="sf-deploy-banner notready" role="alert">
        <b>{wouldFail(view)}</b> Found at {at(view.ready.at)}. Fix it on {view.machine.name}, then press Refresh. Change setup, then Check, says how.
      </div>
    )}
    {view.machine.state === 'offline' && (
      <div className="sf-deploy-banner offline" role="status">
        <b>{view.machine.name} is offline.</b> Turn it on. Refresh and Deploy work again when it answers. {view.machine.detail}
      </div>
    )}
    {view.machine.state === 'missing' && (
      <div className="sf-deploy-banner offline" role="status">
        <b>{view.machine.detail}.</b> <a href={placeLink('deploy', { setup: '1' })}>Set up Deploy again</a>.
      </div>
    )}
    {view.problem && <Problem>{view.problem}</Problem>}
  </>
)

const Waiting = ({ view }: { view: DeployView }) => {
  const { list, last } = view
  const failed = last && last.outcome === 'failed' && (!list || Date.parse(last.at) >= Date.parse(list.at)) ? last : null
  return (
    <>
      {failed && <Problem>{`The last check, at ${at(failed.at)}, failed. Press Refresh to try again. Reason: ${failed.reason ?? 'it gave none'}`}</Problem>}
      {!list && !view.running && <Empty title="Not checked yet">Press Refresh to see what waits for production. It only reads, on {view.machine.name}. The app also checks by itself every 15 minutes.</Empty>}
      {list?.outcome === 'nothing' && <Empty title="Nothing to deploy">{`Production already has every commit that passed the end-to-end tests. Checked at ${at(list.at)}.`}</Empty>}
      {list?.outcome === 'pending' && (
        <>
          <div className="sf-deploy-list-head">
            <Label>{list.commits.length === 1 ? '1 commit waits for production' : `${list.commits.length} commits wait for production`}</Label>
            <span className="sf-muted">checked at {at(list.at)}</span>
          </div>
          <ul className="sf-deploy-commits" aria-label="Commits that wait for production">
            {list.commits.map((commit) => (
              <CommitRow key={commit.sha} commit={commit} repo={view.repo} />
            ))}
          </ul>
        </>
      )}
    </>
  )
}

export const DeployPage = ({ setup = false }: { setup?: boolean }) => {
  const deploy = useDeploy()
  const [confirming, setConfirming] = useState(false)
  const view = deploy.data
  if (!view) return <div className="sf-page">{deploy.error ? <Trouble title="The Deploy page could not be loaded. Reload it to try again." error={deploy.error} /> : <Loading />}</div>
  if (!view.settings || setup)
    return (
      <DeploySetup
        view={view}
        done={async () => {
          await deploy.reload()
          go(placeLink('deploy'))
        }}
      />
    )
  const reachable = view.machine.state === 'ok' || view.machine.state === 'checking'
  const canRun = reachable && !view.running && !view.problem
  const canDeploy = canRun && !view.freeze?.on && !wouldFail(view) && view.list?.outcome === 'pending' && view.list.commits.length > 0
  const refresh = async () => {
    await call('/deploy/refresh', { force: false })
    await deploy.reload()
  }
  const latest = view.deploys[0]
  return (
    <div className="sf-page sf-deploy">
      <Title title="Deploy" sub={`anchor to production, from ${view.machine.name}`}>
        <LinkBtn href={placeLink('deploy', { setup: '1' })}>Change setup</LinkBtn>
        <Btn onClick={refresh} disabled={!canRun} busyText="Starting…" title="Checks what waits for production. It only reads, and deploys nothing.">
          Refresh
        </Btn>
        <Btn look="primary" onClick={() => setConfirming(true)} disabled={!canDeploy}>
          Deploy…
        </Btn>
      </Title>
      <Banners view={view} />
      {view.running && <LiveOutput running={view.running} machine={view.machine.name} />}
      {latest && !view.running && Date.now() - Date.parse(latest.startedAt) < 24 * 60 * 60_000 && <DeployResult record={latest} since={deployedAt(latest, view.shipped)} />}
      <Waiting view={view} />
      <History deploys={view.deploys} />
      {confirming && <DeploySheet view={view} onClose={() => setConfirming(false)} reload={deploy.reload} />}
    </div>
  )
}
