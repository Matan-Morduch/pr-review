import { openPage } from '../../lib/pageHistory'
import { call, useResource } from '../shell/api'
import { placeLink } from '../shell/routes'
import { Btn, Chips, Stats, Title } from '../ui/kit'
import { type CiToday, ciText, groupRuns, moneyText, type RunRow } from './activityView'
import { LogView } from './LogView'
import { MachinesView } from './MachinesView'
import { MergingView } from './MergingView'
import { NowView } from './NowView'
import { tried, Trouble } from './parts'
import { RunSheet } from './RunSheet'
import { type SendEntry, SendView } from './SendView'
import { WatchingView } from './WatchingView'
import { WeekView } from './WeekView'
import './activity.css'

const VIEWS = ['now', 'merging', 'waiting', 'watching', 'machines', 'log', 'week'] as const
type View = (typeof VIEWS)[number]
const VIEW_NAME: Record<View, string> = { now: 'Now', merging: 'Merging', waiting: 'Waiting to send', watching: 'Watching', machines: 'Machines', log: 'Log', week: 'This week' }

interface ActivityAnswer {
  runs: RunRow[]
  today: { cost: number; byItself: number }
  ci: CiToday | null
}

interface AutopilotAnswer {
  paused: string | null
  limits: { runsPerDay: number; budgetPerDay: number }
  today: { runs: number; cost: number }
}

export const ActivityPage = ({ view: asked }: { view: string }) => {
  const view = VIEWS.find((name) => name === asked) ?? 'now'
  const { data, error, reload } = useResource<ActivityAnswer>('/activity', 5000)
  const autopilot = useResource<AutopilotAnswer>('/autopilot', 30_000)
  const sends = useResource<{ items: SendEntry[] }>('/send-queue', 30_000)
  const open = new URLSearchParams(window.location.search).get('run')
  const runs = data?.runs ?? []
  const groups = groupRuns(runs)
  const { paused = null, limits, today } = autopilot.data ?? {}
  const ci = ciText(data?.ci ?? null)
  const views = VIEWS.filter((name) => name !== 'waiting' || sends.data || view === 'waiting')
  const pause = () => tried(() => call('/autopilot/pause', { paused: paused === null }), paused === null ? 'Autopilot is paused. Nothing new starts by itself.' : 'Autopilot works again.').then(autopilot.reload)
  return (
    <div className="sf-page">
      <Title title="Activity" sub={autopilot.data && (paused === null ? 'Autopilot on' : 'Autopilot paused')}>
        {autopilot.data && (
          <Btn look="primary" onClick={pause}>
            {paused === null ? 'Pause all' : 'Start again'}
          </Btn>
        )}
      </Title>
      <Stats
        items={[
          { label: 'Running', value: data ? String(groups.now.length) : '…' },
          { label: ci ? `Queued · ${ci}` : 'Queued', value: data ? String(groups.queued.length) : '…' },
          { label: limits ? `Autopilot runs · of ${limits.runsPerDay}` : 'Autopilot runs today', value: today ? String(today.runs) : data ? String(data.today.byItself) : '…' },
          { label: limits ? `Cost · of $${limits.budgetPerDay}` : 'Cost today', value: today ? moneyText(today.cost) : data ? moneyText(data.today.cost) : '…' },
        ]}
      />
      <Chips label="What to show" choices={views.map((name) => ({ value: name, label: VIEW_NAME[name] }))} on={new Set([view])} onToggle={(name) => openPage(placeLink('activity', { view: name }))} />
      <Trouble error={error} />
      {view === 'now' && data && <NowView runs={runs} reload={reload} />}
      {view === 'merging' && <MergingView />}
      {view === 'waiting' && <SendView items={sends.data?.items ?? []} reload={sends.reload} />}
      {view === 'watching' && <WatchingView />}
      {view === 'machines' && <MachinesView runs={runs} />}
      {view === 'log' && <LogView />}
      {view === 'week' && <WeekView />}
      {open && <RunSheet key={open} id={open} onChange={reload} />}
    </div>
  )
}
