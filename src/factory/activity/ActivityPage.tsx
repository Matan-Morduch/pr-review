import { openPage } from '../../lib/pageHistory'
import { useResource } from '../shell/api'
import { placeLink } from '../shell/routes'
import { Btn, Loading, Segmented, Stats, Title } from '../ui/kit'
import { type CiToday, ciStat, groupRuns, moneyText, type RunRow } from './activityView'
import { LogView } from './LogView'
import { MachinesView } from './MachinesView'
import { MergingView } from './MergingView'
import { NowView } from './NowView'
import { Trouble } from './parts'
import { useAutopilot } from './PauseFooter'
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

export const ActivityPage = ({ view: asked }: { view: string }) => {
  const view = VIEWS.find((name) => name === asked) ?? 'now'
  const { data, error, reload } = useResource<ActivityAnswer>('/activity', 5000)
  const autopilot = useAutopilot()
  const sends = useResource<{ items: SendEntry[] }>('/send-queue', 30_000)
  const open = new URLSearchParams(window.location.search).get('run')
  const runs = data?.runs ?? []
  const groups = groupRuns(runs)
  const { limits, today } = autopilot.data ?? {}
  const ci = ciStat(data?.ci ?? null)
  const views = VIEWS.filter((name) => name !== 'waiting' || sends.data || view === 'waiting')
  return (
    <div className="sf-page">
      <Title title="Activity" sub={autopilot.text}>
        {autopilot.data && (
          <Btn onClick={autopilot.toggle}>
            {autopilot.paused ? 'Resume' : 'Pause all'}
          </Btn>
        )}
      </Title>
      <Stats
        items={[
          { label: 'Running', value: data ? String(groups.now.length) : '…' },
          { label: 'Queued', value: data ? String(groups.queued.length) : '…' },
          { label: limits && limits.runsPerDay !== null ? `Autopilot runs · of ${limits.runsPerDay}` : 'Autopilot runs today', value: today ? String(today.runs) : data ? String(data.today.byItself) : '…' },
          { label: limits && limits.budgetPerDay !== null ? `Cost · of $${limits.budgetPerDay}` : 'Cost today', value: today ? moneyText(today.cost) : data ? moneyText(data.today.cost) : '…' },
          ...(ci ? [ci] : []),
        ]}
      />
      <div className="act-views">
        <Segmented<View> label="What to show" value={view} choices={views.map((name) => ({ value: name, label: VIEW_NAME[name] }))} onChange={(name) => openPage(placeLink('activity', { view: name }))} />
      </div>
      <Trouble error={error} />
      {view === 'now' && !data && !error && <Loading />}
      {view === 'now' && data && <NowView runs={runs} reload={reload} />}
      {view === 'merging' && <MergingView />}
      {view === 'waiting' && <Trouble error={sends.error} />}
      {view === 'waiting' && !sends.data && !sends.error && <Loading />}
      {view === 'waiting' && sends.data && <SendView items={sends.data.items} reload={sends.reload} />}
      {view === 'watching' && <WatchingView />}
      {view === 'machines' && <MachinesView runs={runs} />}
      {view === 'log' && <LogView />}
      {view === 'week' && <WeekView />}
      {open && <RunSheet key={open} id={open} onChange={reload} />}
    </div>
  )
}
