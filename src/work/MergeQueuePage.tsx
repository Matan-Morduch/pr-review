import { useEffect, useState } from 'react'
import { useHub } from '../hub/useHub'
import { Drawer, HubTopBar } from '../hub/Chrome'
import { ActionButton } from '../components/ActionButton'
import { useMergeQueue } from '../lib/mergeQueue'
import { openPage } from '../lib/pageHistory'
import { blockedMerges } from '../factory/inboxDesk'
import { useInbox } from '../hub/useDesk'
import { groupQueue } from './mergeView'
import './work.css'

export const MergeQueuePage = () => {
  const { hub } = useHub()
  const { entries, cancel } = useMergeQueue()
  const [sure, setSure] = useState<number | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    document.title = 'Merge queue — Software Factory'
  }, [])
  const groups = groupQueue(entries, hub?.projects ?? [])
  const waiting = entries.filter((entry) => entry.state === 'queued').length
  const needsYou = blockedMerges(useInbox())
  return (
    <div className="app">
      <HubTopBar crumbs={[{ label: 'Merge queue' }]} />
      <Drawer current={{}} />
      <main className="hub-page wk-page">
        <div className="hub-head">
          <h1>Merge queue</h1>
          <span className="muted">
            Pull requests you approved merge by themselves. {waiting} on their way, {needsYou} need{needsYou === 1 ? 's' : ''} you.
          </span>
        </div>
        {error && <div className="banner banner-error">{error}</div>}
        {groups.length === 0 && <div className="wk-panel muted">Nothing in the merge queue. Approve a PR and queue it from the PR page.</div>}
        {groups.map((group) => (
          <section className="wk-panel" key={group.title}>
            <div className="wk-panel-head">
              <h2>{group.title}</h2>
              {group.ticket && <span className="hub-code">{group.ticket}</span>}
              <span className="muted">
                · {group.entries.length} pull request{group.entries.length === 1 ? '' : 's'} · {group.entries.filter((entry) => entry.state === 'merged').length} merged
              </span>
            </div>
            {group.entries.map((entry) => {
              const ref = `${entry.owner}/${entry.repo}#${entry.number}`
              const href = `?pr=${encodeURIComponent(ref)}`
              return (
                <div className="wk-row wk-queue-row" key={entry.number}>
                  <span className="hub-code">#{entry.number}</span>
                  <span className="wk-row-title">
                    {entry.title}
                    {entry.note && <span className="muted"> · {entry.note}</span>}
                  </span>
                  <span className={`wk-tone wk-tone-${entry.tone}`}>{entry.label}</span>
                  <a className="btn btn-sm" href={href} onClick={(event) => (event.preventDefault(), openPage(href))}>
                    Open pull request
                  </a>
                  {entry.state !== 'merged' &&
                    (sure === entry.number ? (
                      <>
                        <ActionButton
                          className="btn btn-sm"
                          onClick={() => {
                            setSure(null)
                            return cancel(ref).catch((failure: unknown) => setError(failure instanceof Error ? failure.message : String(failure)))
                          }}
                        >
                          Yes, stop merging
                        </ActionButton>
                        <button className="link-button" onClick={() => setSure(null)}>
                          Keep it
                        </button>
                      </>
                    ) : (
                      <button className="link-button" onClick={() => setSure(entry.number)}>
                        Stop merging
                      </button>
                    ))}
                </div>
              )
            })}
          </section>
        ))}
      </main>
    </div>
  )
}
