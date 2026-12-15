import { openPage } from '../../lib/pageHistory'
import { call } from '../shell/api'
import { Btn, Empty, Group, Label, LinkBtn, Pill, Row } from '../ui/kit'
import { groupRuns, type RunRow, runDetail, runTitle, runTone, tierTag } from './activityView'
import { type Place, titleInPlace } from '../projectOf'
import { PlaceLine } from '../ui/ProjectPath'
import { usePlaces } from '../usePlaces'
import { placeOfRunRow } from './runNames'
import { searchWith, tried, useNow } from './parts'
import { StopRun } from './StopRun'

const RunLine = ({ run, now, place, reload }: { run: RunRow; now: number; place: Place; reload: () => unknown }) => {
  const tag = tierTag(run.tier)
  return (
    <Row
      id={run.id}
      tone={runTone(run)}
      title={titleInPlace(runTitle(run), place)}
      detail={<PlaceLine place={place} title={runTitle(run)}>{runDetail(run, now)}</PlaceLine>}
      why={(run.state === 'running' ? run.activity : run.state === 'queued' ? '' : run.said) || undefined}
      actions={
        <>
          {tag && <Pill tone={tag.tone}>{tag.text}</Pill>}
          {run.can.stop && run.state === 'queued' && (
            <Btn onClick={() => tried(() => call('/activity/stop', { id: run.id })).then(reload)}>Remove</Btn>
          )}
          {run.can.stop && run.state === 'running' && <StopRun id={run.id} onStopped={reload} />}
          {run.can.open ? <Btn onClick={() => openPage(searchWith({ run: run.id }))}>Open</Btn> : run.state !== 'queued' && <LinkBtn href={run.href}>Open</LinkBtn>}
        </>
      }
    />
  )
}

export const NowView = ({ runs, reload }: { runs: RunRow[]; reload: () => unknown }) => {
  const now = useNow(1000)
  const groups = groupRuns(runs)
  const places = usePlaces()
  const lines = (list: RunRow[], label: string) => (
    <Group lines label={label}>
      {list.map((run) => (
        <RunLine key={run.id} run={run} now={now} place={placeOfRunRow(run, places)} reload={reload} />
      ))}
    </Group>
  )
  return (
    <>
      <Label>Now</Label>
      {groups.now.length === 0 ? <Empty title="Nothing is running">Every Claude run shows here while it works: reviews, investigations, fixes and checks.</Empty> : lines(groups.now, 'Now')}
      {groups.queued.length > 0 && (
        <>
          <Label>Queued</Label>
          {lines(groups.queued, 'Queued')}
        </>
      )}
      {groups.finished.length > 0 && (
        <>
          <Label>Ended in the last day</Label>
          {lines(groups.finished, 'Ended in the last day')}
        </>
      )}
    </>
  )
}
