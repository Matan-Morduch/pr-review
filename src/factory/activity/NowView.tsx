import { openPage } from '../../lib/pageHistory'
import { call, useResource } from '../shell/api'
import { placeLink } from '../shell/routes'
import { Btn, Empty, Group, Label, LinkBtn, Loading, Pill, Row } from '../ui/kit'
import { brokenLines, groupRuns, type MachineRow, type RunRow, runDetail, runTitle, runTone, tierTag, type TimerRow } from './activityView'
import { MergingView } from './MergingView'
import { type Place, titleInPlace } from '../projectOf'
import { PlaceLine } from '../ui/ProjectPath'
import { usePlaces } from '../usePlaces'
import { placeOfRunRow } from './runNames'
import { searchWith, tried, Trouble, useAskAgain, useNow } from './parts'
import { SendView } from './SendView'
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

export const RunLines = ({ runs, label, reload }: { runs: RunRow[]; label: string; reload: () => unknown }) => {
  const now = useNow(1000)
  const places = usePlaces()
  return (
    <Group lines label={label}>
      {runs.map((run) => (
        <RunLine key={run.id} run={run} now={now} place={placeOfRunRow(run, places)} reload={reload} />
      ))}
    </Group>
  )
}

const Broken = () => {
  const now = useNow()
  const machines = useResource<{ machines: MachineRow[] }>('/activity/machines', 30_000)
  const timers = useResource<{ timers: TimerRow[] }>('/timers', 10_000)
  useAskAgain(timers.reload, 10_000)
  const places = usePlaces()
  const named = (machines.data?.machines ?? []).map((machine) => ({ ...machine, waits: machine.waits.map((name) => places.nameOf(name) || name) }))
  const lines = brokenLines(named, timers.data?.timers ?? [], now)
  return (
    <>
      <Trouble error={machines.error ?? timers.error} />
      {lines.length > 0 && (
        <Group lines label="Does not work">
          {lines.map((line) => (
            <Row key={line.id} id={line.id} tone={line.tone} title={line.title} detail={line.detail} actions={line.machine && <LinkBtn href={placeLink('settings', { section: 'machines' })}>Open</LinkBtn>} />
          ))}
        </Group>
      )}
    </>
  )
}

export const NowView = ({ runs, reload }: { runs: RunRow[] | null; reload: () => unknown }) => {
  const groups = groupRuns(runs ?? [])
  return (
    <>
      <Broken />
      {!runs && <Loading />}
      {runs && (
        <>
          <Label>Claude is working · {groups.now.length}</Label>
          {groups.now.length === 0 ? <Empty title="Claude is not working on anything">Every review, fix and check shows here while Claude works on it. What ended is in History.</Empty> : <RunLines runs={groups.now} label="Claude is working" reload={reload} />}
        </>
      )}
      {groups.asks.length > 0 && (
        <>
          <Label>Waiting for your answer · {groups.asks.length}</Label>
          <RunLines runs={groups.asks} label="Waiting for your answer" reload={reload} />
        </>
      )}
      {groups.queued.length > 0 && (
        <>
          <Label>Waiting to start · {groups.queued.length}</Label>
          <RunLines runs={groups.queued} label="Waiting to start" reload={reload} />
        </>
      )}
      <MergingView />
      <SendView />
    </>
  )
}
