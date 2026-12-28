import { useState } from 'react'
import { type JobView, requestJob } from '../../api'
import { chipForProject, type DeployView } from '../../deploy/deployState'
import { mediaUrl } from '../../hub/devtest'
import { cleanChannel } from '../../lib/channelNames'
import { timeAgo } from '../../lib/time'
import { openRun } from '../activity/openRun'
import type { ItemDetail } from '../itemTypes'
import { cleanFlags, draftOfJob, isFlagKey, MAX_RELEASE_TEXT, type Picture, RELEASE_CHANNEL, type ReleaseRun, releaseRows, rowLabel } from '../release'
import { failedRows } from '../rowRun'
import { call, useResource } from '../shell/api'
import { placeLink } from '../shell/routes'
import { Btn, Loading, Pill, Problem, Row, Sheet } from '../ui/kit'
import { RESULT_TONE, resultText, useSheetKey } from './sheets'
import { useKept } from './store'

interface Facts {
  flags: { key: string; state: 'open' | 'closed' | 'missing' | 'unknown'; closedFor: number; openFor: number }[]
  flagNote: string
  key: { saved: boolean; email: string | null; expired: boolean }
  problem: string | null
}

interface Edits {
  post?: boolean
  picked?: string[]
  typed?: string[]
  channel?: string
  note?: string
  // The draft the text and pictures belong to. A newer one replaces them.
  of?: string
  text?: string
  pictures?: Picture[]
}

const parse = (text: string): Edits => {
  try {
    return JSON.parse(text || '{}') as Edits
  } catch {
    return {}
  }
}

const STATE = { open: 'open already', closed: 'closed', missing: 'not in production Backoffice', unknown: 'not known' } as const
const ONCE = 10 * 60_000

const Pictures = ({ job, pictures, change }: { job: string; pictures: Picture[]; change: (pictures: Picture[]) => void }) => (
  <ul className="sf-release-pictures" aria-label="Pictures in the message">
    {pictures.map((picture, at) => (
      <li key={picture.file}>
        <a href={mediaUrl(job, picture.file)} target="_blank" rel="noreferrer" title="Open it large">
          <img src={mediaUrl(job, picture.file)} alt={picture.title || `Picture ${at + 1}`} />
        </a>
        <span>{picture.title}</span>
        <div>
          {at > 0 && (
            <Btn look="ghost" aria-label={`Move picture ${at + 1} earlier`} onClick={() => change(pictures.map((one, place) => (place === at - 1 ? picture : place === at ? pictures[at - 1] : one)))}>
              Move earlier
            </Btn>
          )}
          <Btn look="ghost" aria-label={`Leave picture ${at + 1} out`} onClick={() => change(pictures.filter((one) => one !== picture))}>
            Leave out
          </Btn>
        </div>
      </li>
    ))}
  </ul>
)

export const ReleaseSheet = ({ item, project, jobs, onClose, onDone }: { item: ItemDetail; project: string; jobs: readonly JobView[]; onClose: () => void; onDone: () => Promise<void> }) => {
  const key = useSheetKey('release')
  const [kept, setKept] = useKept(item.id, 'release', '')
  const edits = parse(kept)
  const change = (part: Edits) => setKept(JSON.stringify({ ...edits, ...part }))
  const facts = useResource<Facts>(`/item/release?${new URLSearchParams([['id', item.id], ...cleanFlags(edits.typed).map((flag) => ['flag', flag])])}`, ONCE)
  const answer = useResource<{ run: ReleaseRun | null }>(`/item/release/run?${new URLSearchParams({ id: item.id, key })}`, 1000)
  const last = useResource<{ run: ReleaseRun | null }>(`/item/release/last?id=${encodeURIComponent(item.id)}`)
  const deploy = useResource<DeployView>('/deploy', 60_000).data
  const [typing, setTyping] = useState('')
  const [failure, setFailure] = useState<string | null>(null)

  const run = answer.data?.run ?? null
  const failed = run ? failedRows(run) : []
  const over = run !== null && !run.running && failed.length === 0
  const known = facts.data?.flags ?? []
  const closed = known.filter((flag) => flag.state === 'closed')
  // One closed flag is surely the one you mean. With more, you pick.
  const picked = (edits.picked ?? (closed.length === 1 ? [closed[0].key] : [])).filter((flag) => closed.some((one) => one.key === flag))
  const post = edits.post === true
  const channel = edits.channel ?? RELEASE_CHANNEL
  const drafting = jobs.findLast((job) => job.kind === 'release-draft')
  const busy = drafting?.state === 'queued' || drafting?.state === 'running'
  const draft = jobs.filter((job) => job.kind === 'release-draft').map(draftOfJob).findLast((found) => found !== null) ?? null
  const mine = !draft || edits.of === draft.job
  const text = (mine ? edits.text : undefined) ?? draft?.text ?? ''
  const pictures = (mine ? edits.pictures : undefined) ?? draft?.pictures ?? []
  const changeDraft = (part: Pick<Edits, 'text' | 'pictures'>) => change({ text, pictures, ...part, of: draft?.job })
  const rows = run?.rows ?? releaseRows(picked, post)
  const before = last.data?.run && last.data.run.key !== key && last.data.run.url ? last.data.run : null
  const waits = deploy ? chipForProject({ pending: deploy.list?.outcome === 'pending' ? deploy.list.commits : [], shipped: deploy.shipped }, project, new Date()) : null
  const flagNames = picked.length > 0 ? picked : known.filter((flag) => flag.state === 'open').map((flag) => flag.key)

  const leave = async () => {
    onClose()
    // The text went out; the flag and channel you wrote are right for the next time too.
    if (over) setKept(JSON.stringify({ typed: edits.typed, channel: edits.channel }))
    await onDone()
  }
  const go = async () => {
    setFailure(null)
    try {
      await call('/item/release', { id: item.id, key, flags: picked, post, channel, text, pictures, job: draft?.job })
      await answer.reload()
    } catch (error) {
      setFailure(error instanceof Error ? error.message : String(error))
    }
  }
  const prepare = async (note = '') => {
    await requestJob(project, { kind: 'release-draft', subject: project, input: { flags: flagNames.join(', '), ...(note ? { note, before: text } : {}) } })
    change({ note: '' })
    await onDone()
  }
  const add = () => {
    change({ typed: [...new Set([...(edits.typed ?? []), typing])], picked: [...new Set([...picked, typing])] })
    setTyping('')
  }
  // Until the flags are known, a message could go out about a feature that is still closed.
  const flagsKnown = facts.data !== null || facts.error !== null
  const ready = flagsKnown && rows.length > 0 && (!post || (text.trim() !== '' && text.length <= MAX_RELEASE_TEXT && cleanChannel(channel) !== null && !busy))
  return (
    <Sheet
      wide
      title="Open in production"
      onClose={() => void leave()}
      actions={
        over ? (
          <Btn look="primary" onClick={leave}>
            Finish
          </Btn>
        ) : (
          <>
            <Btn onClick={leave}>{run ? 'Not yet' : 'Cancel'}</Btn>
            <Btn look="primary" disabled={!ready || run?.running === true} onClick={go}>
              {run?.running ? 'Working…' : failed.length > 0 ? 'Try again from the failed one' : picked.length === 0 && post ? 'Send the message' : post ? 'Open and send' : 'Open in production'}
            </Btn>
          </>
        )
      }
    >
      {!run && (
        <>
          <fieldset className="sf-release-choice">
            <legend className="sf-hidden">What to do</legend>
            <label>
              <input type="radio" name="release-post" checked={!post} onChange={() => change({ post: false })} /> Only open the flag
            </label>
            <label>
              <input type="radio" name="release-post" checked={post} onChange={() => change({ post: true })} /> Open it and tell {channel}
            </label>
          </fieldset>
          {!facts.data && !facts.error && <Loading>Looking for the flag…</Loading>}
          {facts.data && (
            <ul className="sf-group" aria-label="Feature flags">
              {known.map((flag) => (
                <li key={flag.key} className="sf-check">
                  <input id={`flag-${flag.key}`} type="checkbox" checked={picked.includes(flag.key)} disabled={flag.state !== 'closed'} onChange={(event) => change({ picked: event.target.checked ? [...picked, flag.key] : picked.filter((one) => one !== flag.key) })} />
                  <label htmlFor={`flag-${flag.key}`}>{flag.key}</label>
                  <span className="sf-right">
                    {flag.closedFor > 0 && <span className="sf-muted">stays closed for {flag.closedFor} · </span>}
                    <Pill tone={flag.state === 'open' ? 'done' : undefined}>{STATE[flag.state]}</Pill>
                  </span>
                </li>
              ))}
              <li className="sf-check">
                <input aria-label="Name of another flag" placeholder={known.length === 0 ? 'No flag found. Write its name, like NEW_THING' : 'Another flag, like NEW_THING'} value={typing} spellCheck={false} onChange={(event) => setTyping(event.target.value.trim().toUpperCase())} />
                <Btn disabled={!isFlagKey(typing)} onClick={add}>
                  Add
                </Btn>
              </li>
            </ul>
          )}
          {facts.data?.problem && (
            <Problem>
              {facts.data.problem}. <a href={placeLink('settings', { section: 'integrations' })}>Open Settings</a>
            </Problem>
          )}
          {waits?.kind === 'waiting' && picked.length > 0 && <Problem>Part of this feature still waits for a deploy to production: {waits.text}. Opened now, the flag may show people half of it.</Problem>}
          {post && flagsKnown && picked.length === 0 && !known.some((flag) => flag.state === 'open') && <Problem>No flag is picked, so no flag opens. The message would still go out.</Problem>}
          {post && (
            <>
              {before && (
                <Problem>
                  A message about this went to {before.channel} already ({timeAgo(before.at)}). <a href={before.url} target="_blank" rel="noreferrer">Look at it</a> before you send another.
                </Problem>
              )}
              <label className="sf-field">
                <span className="sf-muted">Channel</span>
                <input value={channel} spellCheck={false} onChange={(event) => change({ channel: event.target.value })} />
              </label>
              {busy && drafting ? (
                <Row tone="moving" title="Claude prepares the text and the pictures" detail="It takes a picture of each new thing. You can close this and come back." actions={<Btn onClick={() => openRun(`job:${drafting.id}`)}>Watch</Btn>} />
              ) : (
                <>
                  {drafting?.state === 'failed' && <Problem>Claude could not prepare it: {drafting.answer?.slice(0, 200) || 'no reason given'}</Problem>}
                  {!draft && <Row title="Let Claude prepare it" detail="It writes the text and takes one picture of each new thing. Nothing is sent." actions={<Btn onClick={() => prepare()}>Prepare</Btn>} />}
                </>
              )}
              <label className="sf-field">
                <span className="sf-muted">
                  Message. **Two stars** make it bold{text.length > MAX_RELEASE_TEXT ? ` · ${text.length - MAX_RELEASE_TEXT} letters too long for one message` : ''}
                </span>
                <textarea rows={9} value={text} disabled={busy} onChange={(event) => changeDraft({ text: event.target.value })} />
              </label>
              {draft && pictures.length > 0 && <Pictures job={draft.job} pictures={pictures} change={(next) => changeDraft({ pictures: next })} />}
              {draft?.note && <span className="sf-muted">{draft.note}</span>}
              {draft && !busy && (
                <label className="sf-field">
                  <span className="sf-muted">Something wrong? Claude makes the text and the pictures again</span>
                  <textarea rows={2} value={edits.note ?? ''} placeholder="The second picture should show the email" onChange={(event) => change({ note: event.target.value })} />
                  <Btn disabled={!edits.note?.trim()} onClick={() => prepare(edits.note?.trim())}>
                    Ask Claude to change it
                  </Btn>
                </label>
              )}
            </>
          )}
        </>
      )}
      {rows.length > 0 && (
        <ul className="sf-group" aria-label="What happens">
          {rows.map((row) => {
            const result = run?.results[row]
            return (
              <li key={row} className="sf-check">
                <span>{rowLabel(row, run?.channel ?? channel, (run?.pictures ?? pictures).length)}</span>
                <span className="sf-right">{result ? <Pill tone={RESULT_TONE[result.state]}>{resultText(result, result.note || 'Finished')}</Pill> : <span className="sf-muted">{run ? 'waits for the one before' : 'not done yet'}</span>}</span>
              </li>
            )
          })}
        </ul>
      )}
      {picked.length > 0 && !run && <span className="sf-muted">This changes production for real users. Backoffice also tells its own updates channel who opened the flag.</span>}
      {run?.url && (
        <a href={run.url} target="_blank" rel="noreferrer">
          Open the message in Slack
        </a>
      )}
      <Problem>{failure ?? facts.error ?? answer.error}</Problem>
    </Sheet>
  )
}
