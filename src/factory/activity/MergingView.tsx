import { shortPrTitle } from '../../lib/prTitle'
import { call, useResource } from '../shell/api'
import { prLink } from '../shell/routes'
import { Btn, Empty, Group, Label, LinkBtn, Loading, Pill, Row } from '../ui/kit'
import { type MergeLine, mergeLines, type QueueRow } from './activityView'
import { PlaceLine } from '../ui/ProjectPath'
import { usePlaces } from '../usePlaces'
import { tried, Trouble, useNow } from './parts'

const STEP_MARK = { done: '◆', now: '◐', next: '○' }
const STEP_WORD = { done: 'finished', now: 'now', next: 'later' }

export const MergingView = () => {
  const now = useNow()
  const places = usePlaces()
  const { data, error, reload } = useResource<{ entries: QueueRow[] }>('/merge-queue', 15_000)
  const { lines, merged } = mergeLines(data?.entries ?? [], now)
  const row = ({ entry, tone, pill, detail, steps }: MergeLine) => {
    const repo = `${entry.owner}/${entry.repo}`
    const href = prLink(repo, entry.number)
    return (
      <Row
        key={entry.key}
        id={entry.key}
        tone={tone}
        title={`#${entry.number} ${shortPrTitle(entry.title)}`}
        full={entry.title}
        href={href}
        pill={<Pill tone={tone === 'waiting' ? undefined : tone}>{pill}</Pill>}
        detail={
          <PlaceLine place={places.ofPr({ repo, number: entry.number })} title={entry.title}>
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
          </PlaceLine>
        }
        actions={
          <>
            {entry.state === 'stopped' && <LinkBtn href={href}>Resolve</LinkBtn>}
            {entry.state !== 'merged' && <Btn onClick={() => tried(() => call(`/merge-queue?${new URLSearchParams({ ref: entry.key })}`, undefined, 'DELETE'), `#${entry.number} is out of the queue. Your approval stays.`).then(reload)}>{entry.state === 'stopped' ? 'Take it out' : 'Stop merging'}</Btn>}
          </>
        }
      />
    )
  }
  return (
    <>
      <Label>Merge queue · one at a time</Label>
      <Trouble error={error} />
      {!data && !error && <Loading />}
      {data && lines.length === 0 ? <Empty title="Nothing waits to merge">Approve a pull request with "Approve and merge when ready" and it shows here.</Empty> : lines.length > 0 && <Group lines label="Merge queue">{lines.map(row)}</Group>}
      <div className="sf-card sf-muted">Nothing merges except through this queue, and only after you approve. Autopilot can never merge.</div>
      {merged.length > 0 && (
        <>
          <Label>Merged in the last day</Label>
          <Group lines label="Merged in the last day">{merged.map(row)}</Group>
        </>
      )}
    </>
  )
}
