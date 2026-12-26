import { shortPrTitle } from '../../lib/prTitle'
import { call, useResource } from '../shell/api'
import { prLink } from '../shell/routes'
import { Btn, Group, Label, LinkBtn, Pill, Row } from '../ui/kit'
import { type MergeLine, mergeLines, type QueueRow } from './activityView'
import { PlaceLine } from '../ui/ProjectPath'
import { usePlaces } from '../usePlaces'
import { tried, Trouble, useNow } from './parts'

const STEP_MARK = { done: '◆', now: '◐', next: '○' }
const STEP_WORD = { done: 'finished', now: 'now', next: 'later' }

// A section of Now, there only while something waits to merge.
export const MergingView = () => {
  const now = useNow()
  const places = usePlaces()
  const { data, error, reload } = useResource<{ entries: QueueRow[] }>('/merge-queue', 15_000)
  const lines = mergeLines(data?.entries ?? [], now)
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
            <Btn onClick={() => tried(() => call(`/merge-queue?${new URLSearchParams({ ref: entry.key })}`, undefined, 'DELETE'), `#${entry.number} is out of the queue. Your approval stays.`).then(reload)}>{entry.state === 'stopped' ? 'Take it out' : 'Stop merging'}</Btn>
          </>
        }
      />
    )
  }
  return (
    <>
      <Trouble error={error} />
      {lines.length > 0 && (
        <>
          <Label>Merging · {lines.length} · one at a time, only what you approved</Label>
          <Group lines label="Merging">
            {lines.map(row)}
          </Group>
        </>
      )}
    </>
  )
}
