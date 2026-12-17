import { useEffect, useState } from 'react'
import { fetchActiveRuns } from '../api'
import { useHub } from '../hub/useHub'
import { Drawer, HubTopBar } from '../hub/Chrome'
import { useMergeQueue } from '../lib/mergeQueue'
import { openPage } from '../lib/pageHistory'
import { timeAgo } from '../lib/time'
import { needsYouOf } from '../factory/inboxDesk'
import type { InboxView } from '../factory/inboxTypes'
import { useDesk } from '../hub/useDesk'
import { type ActiveRun, buildToday, type NeedsYou } from './today'
import { watchTopics } from '../lib/stream/useTopic'
import './work.css'

const follow = (href: string) => (event: { preventDefault: () => void }) => {
  event.preventDefault()
  openPage(href)
}

const prLink = (owner: string, repo: string, number: number) => `?pr=${encodeURIComponent(`${owner}/${repo}#${number}`)}`

export const needsYouText = (inbox: InboxView | null) => (!inbox ? '' : inbox.count === 0 ? 'Nothing needs you.' : `${inbox.count} thing${inbox.count === 1 ? '' : 's'} need${inbox.count === 1 ? 's' : ''} you.`)

export const NeedsYouList = ({ entries, loading, error }: { entries: NeedsYou[]; loading: boolean; error: string | null }) => (
  <section className="wk-panel attn-you" aria-label="Needs you">
    <div className="wk-panel-head">
      <h2>Needs you</h2>
      {entries.length > 0 && <span className="count-badge count-you">{entries.length}</span>}
    </div>
    {error && <div className="muted">Could not refresh, so this may be out of date: {error}</div>}
    {loading && !error && <div className="muted">Loading…</div>}
    {!loading && !error && entries.length === 0 && <div className="muted">Nothing needs you.</div>}
    {entries.map((entry) => (
      <a key={entry.key} className="wk-row wk-need" href={entry.href} onClick={follow(entry.href)}>
        <span className="wk-need-what">{entry.what}</span>
        <span className="wk-row-title">
          <b>{entry.title}</b>
          {entry.detail && <span className="muted"> · {entry.detail}</span>}
        </span>
        <span className="btn btn-sm">{entry.action}</span>
      </a>
    ))}
  </section>
)

export const TodayPage = () => {
  const { hub, error } = useHub()
  const { entries } = useMergeQueue()
  const [runs, setRuns] = useState<ActiveRun[]>([])
  const { inbox, error: inboxError } = useDesk()
  useEffect(() => {
    document.title = 'Today — Software Factory'
    const load = () => fetchActiveRuns().then((answer) => setRuns(answer.runs), () => undefined)
    return watchTopics(['runs'], load, { downMs: 20_000 })
  }, [])
  const today = buildToday(hub?.projects ?? [], entries, runs, new Date())
  const date = new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date())
  return (
    <div className="app">
      <HubTopBar crumbs={[{ label: 'Today' }]} />
      <Drawer current={{}} />
      <main className="hub-page wk-page wk-today">
        <div className="hub-head">
          <h1>Today</h1>
          <span className="muted">
            {date}. {needsYouText(inbox)}{' '}
            {today.onTheirWay.length > 0 ? `${today.onTheirWay.length} pull request${today.onTheirWay.length === 1 ? ' is' : 's are'} on ${today.onTheirWay.length === 1 ? 'its' : 'their'} way to master.` : ''}
          </span>
        </div>
        {error && <div className="banner banner-error">Could not load the projects: {error}</div>}
        <NeedsYouList entries={needsYouOf(inbox?.blocked ?? [])} loading={!inbox} error={inboxError} />
        <div className="wk-columns wk-columns-2">
          <section className="wk-panel" aria-label="On their way to master">
            <div className="wk-panel-head">
              <h2>On their way to master</h2>
              <span className="muted">approved, merging by themselves</span>
            </div>
            {today.onTheirWay.length === 0 && <div className="muted">None in the merge queue.</div>}
            {today.onTheirWay.map((entry) => (
              <a key={entry.number} className="wk-row" href={prLink(entry.owner, entry.repo, entry.number)} onClick={follow(prLink(entry.owner, entry.repo, entry.number))}>
                <span className="hub-code">#{entry.number}</span>
                <span className="wk-row-title">{entry.title}</span>
                <span className="muted">{entry.note}</span>
              </a>
            ))}
          </section>
          <section className="wk-panel" aria-label="Claude is working">
            <div className="wk-panel-head">
              <h2>Claude is working</h2>
              <span className="muted">
                {runs.length} run{runs.length === 1 ? '' : 's'}
              </span>
            </div>
            {today.working.length === 0 && <div className="muted">Nothing running.</div>}
            {today.working.map((run) => (
              <div key={run.detail} className="wk-row">
                <span className="spinner" />
                <span className="wk-row-title">{run.label}</span>
                <span className="muted">{run.startedAt ? `started ${timeAgo(run.startedAt)}` : ''}</span>
              </div>
            ))}
          </section>
        </div>
        <section className="wk-panel" aria-label="Ready to review">
          <div className="wk-panel-head">
            <h2>Ready to review</h2>
            <span className="muted">nothing blocks these</span>
          </div>
          {hub && today.readyToReview.length === 0 && <div className="muted">Nothing waiting for a review.</div>}
          {today.readyToReview.map(({ pr, project, action }) => (
            <a key={pr.number} className="wk-row" href={`?pr=${encodeURIComponent(`${pr.repo}#${pr.number}`)}`} onClick={follow(`?pr=${encodeURIComponent(`${pr.repo}#${pr.number}`)}`)}>
              <span className="hub-code">#{pr.number}</span>
              <span className="wk-row-title">
                {pr.title}
                <span className="muted">
                  {' '}
                  · {project} · +{pr.additions} −{pr.deletions} · {pr.detail}
                </span>
              </span>
              <span className="btn btn-sm">{action}</span>
            </a>
          ))}
        </section>
        <div className="muted">Done today: {today.doneToday} merged.</div>
      </main>
    </div>
  )
}
