import { useEffect, useState } from 'react'
import { fetchOpenPrs } from '../api'
import { openPage } from '../lib/pageHistory'
import { timeAgo } from '../lib/time'
import { Drawer, HubTopBar } from './Chrome'
import { prLink } from './hub'
import { groupOpenPrs, type OpenPr } from './openPrs'
import { useHub } from './useHub'
import '../work/work.css'

const go = (href: string) => (event: React.MouseEvent) => {
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return
  event.preventDefault()
  openPage(href)
}

export const OpenPrsPage = () => {
  const { hub } = useHub()
  const [prs, setPrs] = useState<OpenPr[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    document.title = 'Pull requests — Software Factory'
    fetchOpenPrs()
      .then((answer) => setPrs(answer.prs))
      .catch((failure: unknown) => setError(failure instanceof Error ? failure.message : String(failure)))
  }, [])
  const statusOf = (pr: OpenPr) => hub?.projects.flatMap((project) => project.prs).find((known) => known.repo === pr.repo && known.number === pr.number)?.status ?? null
  const groups = prs ? groupOpenPrs(prs, hub?.projects ?? []) : []
  return (
    <div className="app">
      <HubTopBar crumbs={[{ label: 'Pull requests' }]} />
      <Drawer current={{}} />
      <main className="hub-page wk-page">
        <div className="hub-head">
          <h1>Pull requests</h1>
          <span className="muted">{prs ? `Your ${prs.length} open pull request${prs.length === 1 ? '' : 's'}, by project. Click one to open it here.` : 'Loading from GitHub…'}</span>
        </div>
        {error && <div className="banner banner-error">Could not load from GitHub: {error}</div>}
        {prs && prs.length === 0 && <div className="wk-panel muted">You have no open pull requests.</div>}
        {groups.map((group) => (
          <section className="wk-panel" key={group.ticket || 'none'}>
            <div className="wk-panel-head">
              {group.ticket && (
                <a className="hub-code" href={`?project=${group.ticket}`} onClick={go(`?project=${group.ticket}`)}>
                  {group.ticket}
                </a>
              )}
              <h2>{group.title || group.ticket}</h2>
              <span className="muted">· {group.prs.length}</span>
            </div>
            <ul className="open-prs">
              {group.prs.map((pr) => {
                const href = prLink(pr)
                const status = statusOf(pr)
                return (
                  <li key={`${pr.repo}#${pr.number}`}>
                    <a className="open-pr" href={href} onClick={go(href)}>
                      <span className="hub-code">#{pr.number}</span>
                      <span className="open-pr-title">{pr.title}</span>
                    </a>
                    {pr.draft && <span className="pill">draft</span>}
                    {status && <span className="muted">{status}</span>}
                    {pr.repo !== 'anchor-g/mono' && <span className="muted">{pr.repo}</span>}
                    <span className="muted open-pr-when">{timeAgo(pr.updatedAt)}</span>
                    <a className="muted" href={pr.url} target="_blank" rel="noreferrer" title="Open on GitHub">
                      GitHub
                    </a>
                  </li>
                )
              })}
            </ul>
          </section>
        ))}
      </main>
    </div>
  )
}
