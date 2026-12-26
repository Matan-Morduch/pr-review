import { useEffect, useState } from 'react'
import { fetchTrackPr, trackPr } from '../../api'
import { refreshHub, useHub } from '../../hub/useHub'
import { isFinished } from '../../hub/hubFold'
import { openPage } from '../../lib/pageHistory'
import { itemLink } from '../../factory/shell/routes'
import { closeRuleOf, openText, STAGE_WORDS, TRACK_KINDS, type TrackKind, type TrackView } from '../../factory/trackPr'
import { Btn, Pill, Segmented, Sheet, showToast } from '../../factory/ui/kit'
import { NamedTicket } from '../../factory/ui/ProjectPath'
import './trackPr.css'

const ON_ITS_OWN = ''
const HOLDS_A_PROJECT: readonly TrackKind[] = ['escalation', 'bug']

// A PR you opened outside the app: Track it makes it an item. A PR an item of its own holds opens that item.
export const TrackPr = ({ prRef }: { prRef: string }) => {
  const [view, setView] = useState<TrackView | null>(null)
  const [open, setOpen] = useState(false)
  useEffect(() => {
    let live = true
    fetchTrackPr(prRef, false).then(
      (found) => live && setView(found),
      () => live && setView(null),
    )
    return () => {
      live = false
    }
  }, [prRef])
  if (!view) return null
  // A project that holds it is named in the line above the title already.
  if (view.tracked) return view.tracked.id.startsWith('work:') ? <a className="sf-btn ghost pr-track" href={itemLink(view.tracked.id)} title={`Tracked in ${view.tracked.title}`}>{openText(view.tracked.kind)}</a> : null
  if (!view.pr.stage) return null
  return (
    <>
      <Btn look="ghost" className="pr-track" onClick={() => setOpen(true)} title="Add this PR to your work, so the app takes it through review, merge, the check on demo and close">
        Track it{view.ticket ? ` (${view.ticket})` : ''}
      </Btn>
      {open && <TrackSheet prRef={prRef} onClose={() => setOpen(false)} />}
    </>
  )
}

const TrackSheet = ({ prRef, onClose }: { prRef: string; onClose: () => void }) => {
  const { hub } = useHub()
  const [typed, setTyped] = useState('')
  const [asked, setAsked] = useState('')
  const [view, setView] = useState<TrackView | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [kind, setKind] = useState<TrackKind | null>(null)
  const [project, setProject] = useState<string | null>(null)
  useEffect(() => {
    let live = true
    setView(null)
    fetchTrackPr(prRef, true, asked).then(
      (found) => {
        if (!live) return
        setView(found)
        setError(null)
        setKind(null)
        setProject(null)
      },
      (failed: unknown) => live && setError(failed instanceof Error ? failed.message : String(failed)),
    )
    return () => {
      live = false
    }
  }, [prRef, asked])

  const chosen = kind ?? view?.kind ?? 'task'
  const ticket = chosen === 'task' ? null : (view?.ticket ?? null)
  const suggested = view?.related[0]?.ticket ?? ON_ITS_OWN
  const under = project ?? suggested
  const others = (hub?.projects ?? []).filter((candidate) => !isFinished(candidate) && candidate.ticket !== view?.ticket && !view?.related.some((related) => related.ticket === candidate.ticket))
  const create = async () => {
    const made = await trackPr(prRef, { kind: chosen, ticket: view?.ticket ?? null, project: HOLDS_A_PROJECT.includes(chosen) && under ? under : null })
    showToast('Added to your work. Nothing was started and Linear was not changed.')
    await refreshHub(true)
    openPage(itemLink(made.id))
  }
  const kinds = view?.ticket ? TRACK_KINDS : TRACK_KINDS.filter((entry) => entry.value === 'task')

  return (
    <Sheet
      title="Add this PR to your work"
      onClose={onClose}
      focusField={false}
      actions={
        <>
          <Btn onClick={onClose}>Cancel</Btn>
          <Btn look="primary" disabled={!view} onClick={create}>
            Create it
          </Btn>
        </>
      }
    >
      {error && <p className="sf-muted">Could not read it: {error}</p>}
      {!view && !error && <p className="sf-muted">Reading the PR and its ticket…</p>}
      {view && (
        <div className="track-sheet">
          <section aria-label="Ticket">
            {view.found ? (
              <p>
                <NamedTicket id={view.found.id} name={view.found.title} /> <span className="sf-muted">· {view.found.state}</span>
                <span className="track-labels">
                  {view.found.labels.map((label) => (
                    <Pill key={label}>{label}</Pill>
                  ))}
                </span>
              </p>
            ) : view.ticket ? (
              <p>
                <b>{view.ticket}</b> <span className="sf-muted">· {view.linearError ?? 'not read from Linear'}</span>
              </p>
            ) : (
              <p className="sf-muted">This PR names no ticket. Paste one, or add it as a task.</p>
            )}
            <form
              className="track-ticket"
              onSubmit={(event) => {
                event.preventDefault()
                setAsked(typed.trim().toUpperCase())
              }}
            >
              <input aria-label="Another ticket" value={typed} placeholder={view.ticket ? 'Another ticket' : 'ANCR-1234'} onChange={(event) => setTyped(event.target.value)} />
              <button type="submit" className="sf-btn ghost" disabled={!typed.trim()}>
                Use it
              </button>
            </form>
          </section>
          <section aria-label="Kind">
            <Segmented label="Kind" choices={kinds} value={chosen} onChange={setKind} />
            {chosen === 'escalation' && <p className="sf-muted">A bug fix with the escalation rule.</p>}
          </section>
          {HOLDS_A_PROJECT.includes(chosen) && (
            <label className="sf-field">
              <span className="sf-muted">Under a project, as one of its bugs</span>
              <select value={under} onChange={(event) => setProject(event.target.value)}>
                {view.related.map((related) => (
                  <option key={related.ticket} value={related.ticket}>
                    {related.title} ({related.ticket}) · {related.why}
                  </option>
                ))}
                <option value={ON_ITS_OWN}>On its own</option>
                {others.map((candidate) => (
                  <option key={candidate.ticket} value={candidate.ticket}>
                    {candidate.title || candidate.ticket} ({candidate.ticket})
                  </option>
                ))}
              </select>
            </label>
          )}
          <ul className="track-facts">
            <li>
              Starts at <b>{STAGE_WORDS[view.pr.stage ?? 'review']}</b>, from the PR as it is now.
            </li>
            <li>{view.session ? `Claude goes on with the conversation of this PR on ${view.session.machine}, with all it knows.` : 'Claude has not started on this PR yet. It starts when you ask.'}</li>
            <li>After the merge the app waits for demo, then checks it there, as for bugs.</li>
            <li>{closeRuleOf(chosen, ticket)}</li>
          </ul>
          <p className="sf-muted">Nothing is started and Linear is not changed.</p>
        </div>
      )}
    </Sheet>
  )
}
