import { useHub } from '../../hub/useHub'
import { call, useResource } from '../shell/api'
import { itemLink, prLink } from '../shell/routes'
import { Btn, Empty, Group, Label, LinkBtn, Pill, Row } from '../ui/kit'
import { bareTitle, type MergeLine, mergeLines, type QueueRow } from './activityView'
import { tried, Trouble, useNow } from './parts'

const STEP_MARK = { done: '◆', now: '◐', next: '○' }
const STEP_WORD = { done: 'finished', now: 'now', next: 'later' }

export const MergingView = () => {
  const now = useNow()
  const { hub } = useHub()
  const { data, error, reload } = useResource<{ entries: QueueRow[] }>('/merge-queue', 15_000)
  const ticketOf = new Map((hub?.projects ?? []).flatMap((project) => project.prs.map((pr) => [`${pr.repo}#${pr.number}`, project.ticket] as const)))
  const { lines, merged } = mergeLines(data?.entries ?? [], now)
  const row = ({ entry, tone, pill, detail, steps }: MergeLine) => {
    const repo = `${entry.owner}/${entry.repo}`
    const ticket = ticketOf.get(`${repo}#${entry.number}`)
    const href = prLink(repo, entry.number)
    return (
      <Row
        key={entry.key}
        id={entry.key}
        tone={tone}
        title={`#${entry.number} ${ticket ? bareTitle(entry.title) : entry.title}`}
        href={href}
        pill={
          ticket && (
            <a href={itemLink(`feature:${ticket}`)}>
              <Pill>{ticket}</Pill>
            </a>
          )
        }
        detail={
          <>
            {steps.map((step) => (
              <span key={step.name} className="act-step">
                {step.name}{' '}
                <span role="img" aria-label={STEP_WORD[step.state]}>
                  {STEP_MARK[step.state]}
                </span>
                {' · '}
              </span>
            ))}
            {detail}
          </>
        }
        actions={
          <>
            <Pill tone={tone === 'waiting' ? undefined : tone}>{pill}</Pill>
            {entry.state === 'stopped' && <LinkBtn href={href}>Resolve</LinkBtn>}
            {entry.state !== 'merged' && <Btn onClick={() => tried(() => call(`/merge-queue?${new URLSearchParams({ ref: entry.key })}`, undefined, 'DELETE'), `#${entry.number} is out of the queue. Your approval stays.`).then(reload)}>Stop merging</Btn>}
          </>
        }
      />
    )
  }
  return (
    <>
      <Label>Merge queue · one at a time</Label>
      <Trouble error={error} />
      {data && lines.length === 0 ? <Empty title="Nothing waits to merge">Approve a pull request with "Approve and merge when ready" and it shows here.</Empty> : <Group label="Merge queue">{lines.map(row)}</Group>}
      <div className="sf-card sf-muted">Nothing merges except through this queue, and only after you approve. Autopilot can never merge.</div>
      {merged.length > 0 && (
        <>
          <Label>Merged in the last day</Label>
          <Group label="Merged in the last day">{merged.map(row)}</Group>
        </>
      )}
    </>
  )
}
