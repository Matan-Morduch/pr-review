import { type ReactNode } from 'react'
import { call, useResource } from '../shell/api'
import { Btn, Group, Label, LinkBtn, Loading, Row } from '../ui/kit'
import { dailyLine, type DailyRow, type Line, mergeLines, type QueueRow, rolloutLine, type RolloutRow, sortTimers, timerLine, type TimerRow, waitLine, type WaitRow } from './activityView'
import { NOWHERE, type Place } from '../projectOf'
import { PlaceLine } from '../ui/ProjectPath'
import { usePlaces } from '../usePlaces'
import { tried, Trouble, useAskAgain, useNow } from './parts'

interface Watching {
  rollouts: RolloutRow[]
  waits: WaitRow[]
  waitsError: string | null
  daily: DailyRow[]
}

const LineRow = ({ id, line, href, place = NOWHERE, children }: { id: string; line: Line; href?: string; place?: Place; children?: ReactNode }) => <Row id={id} tone={line.tone} title={line.title} detail={<PlaceLine place={place} title={line.title}>{line.detail}</PlaceLine>} href={href} actions={children} />

export const WatchingView = () => {
  const now = useNow()
  const places = usePlaces()
  const timers = useResource<{ timers: TimerRow[] }>('/timers', 10_000)
  useAskAgain(timers.reload, 10_000)
  const queue = useResource<{ entries: QueueRow[] }>('/merge-queue', 15_000)
  const watching = useResource<Watching>('/activity/watching', 30_000)
  const { rollouts = [], waits = [], daily = [] } = watching.data ?? {}
  const merging = mergeLines(queue.data?.entries ?? [], now).lines.find((line) => line.tone === 'moving')
  const act = (path: string, body: unknown, said?: string) => tried(() => call(path, body), said).then(watching.reload)
  const more: Record<string, string> = { 'merge-queue': merging ? `#${merging.entry.number} ${merging.entry.note}` : '', waits: waits.length > 0 ? `${waits.length} waiting` : '' }
  const byHand: Record<string, ReactNode> = {
    waits: <Btn onClick={() => act('/waits/check', {}, 'Claude reads the wait threads')}>Check now</Btn>,
    alerts: <Btn onClick={() => act('/work/alerts', {}, 'Claude reads the alert channels')}>Read now</Btn>,
  }
  const onTheirWay = rollouts.filter((rollout) => rollout.state !== 'on-demo')
  const arrived = rollouts.filter((rollout) => rollout.state === 'on-demo')
  const rolloutsAct = (some: RolloutRow[], action: 'recheck' | 'hide') =>
    tried(async () => {
      for (const ticket of new Set(some.map((rollout) => rollout.ticket))) await call(`/automation/rollouts?ticket=${ticket}`, { ids: some.filter((rollout) => rollout.ticket === ticket).map((rollout) => rollout.id), action })
    }).then(watching.reload)
  const rolloutAct = (rollout: RolloutRow, action: 'recheck' | 'hide') => act(`/automation/rollouts?ticket=${rollout.ticket}`, { ids: [rollout.id], action })
  return (
    <>
      <Label>Watching · every timer, last and next tick</Label>
      <Trouble error={timers.error ?? watching.error} />
      {!timers.data && !timers.error && <Loading />}
      <Group lines label="Timers">
        {sortTimers(timers.data?.timers ?? [], now).map((timer) => (
          <LineRow key={timer.name} id={`timer:${timer.name}`} line={timerLine(timer, now, more[timer.name])}>
            {byHand[timer.name]}
          </LineRow>
        ))}
      </Group>
      <div className="act-filter">
        <Label>Rollouts · {rollouts.length} watched</Label>
        <div className="sf-right">
          {onTheirWay.length > 1 && <Btn look="ghost" onClick={() => rolloutsAct(onTheirWay, 'recheck')}>Check all again</Btn>}
          {arrived.length > 1 && <Btn look="ghost" onClick={() => rolloutsAct(arrived, 'hide')}>Clear all on demo</Btn>}
        </div>
      </div>
      <Group lines label="Rollouts">
        {watching.data && rollouts.length === 0 && <Row title="No merged fix is on its way to demo" />}
        {rollouts.map((rollout) => (
          <LineRow key={rollout.id} place={rollout.bugTickets.length === 1 ? places.of(rollout.bugTickets[0], rollout.ticket) : places.of(rollout.ticket)} id={`rollout:${rollout.id}`} line={rolloutLine(rollout, now)} href={`?pr=${encodeURIComponent(`${rollout.repo}#${rollout.number}`)}`}>
            {rollout.state !== 'on-demo' && <Btn onClick={() => rolloutAct(rollout, 'recheck')}>Check again</Btn>}
            <Btn onClick={() => rolloutAct(rollout, 'hide')}>{rollout.state === 'on-demo' ? 'Clear' : 'Stop watching'}</Btn>
          </LineRow>
        ))}
      </Group>
      <Label>Waits · {waits.length}</Label>
      <Trouble error={watching.data?.waitsError ?? null} />
      <Group lines label="Waits">
        {watching.data && waits.length === 0 && <Row title="You are not waiting for anybody" />}
        {waits.map((wait) => (
          <LineRow key={wait.ticket} place={places.of(wait.ticket)} id={`wait:${wait.ticket}`} line={waitLine(wait, now)}>
            {wait.thread && (
              <LinkBtn href={wait.thread} external look="ghost">
                Thread
              </LinkBtn>
            )}
            {wait.state !== 'waiting' && <Btn onClick={() => act('/waits/again', { ticket: wait.ticket })}>Wait a week more</Btn>}
            <Btn onClick={() => act('/waits/stop', { ticket: wait.ticket })}>Stop waiting</Btn>
          </LineRow>
        ))}
      </Group>
      {daily.length > 0 && (
        <>
          <Label>Scheduled reads</Label>
          <Group lines label="Scheduled reads">
            {daily.map((row) => (
              <LineRow key={`${row.kind}-${row.ticket}`} place={places.of(row.ticket)} id={`daily:${row.kind}:${row.ticket}`} line={dailyLine(row, now)}>
                <Btn onClick={() => act(`/jobs?ticket=${row.ticket}`, { kind: row.kind, subject: row.ticket, input: {} }, 'Started. It shows under Now.')}>{row.kind === 'spec-sync' ? 'Compare now' : 'Scan now'}</Btn>
              </LineRow>
            ))}
          </Group>
        </>
      )}
    </>
  )
}
