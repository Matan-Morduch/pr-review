import { openPage } from '../../lib/pageHistory'
import { useResource } from '../shell/api'
import { placeLink } from '../shell/routes'
import { Label, Segmented, Stats, Title } from '../ui/kit'
import { type CiToday, ciStat, moneyText, type RunRow } from './activityView'
import { HistoryView } from './HistoryView'
import { NowView } from './NowView'
import { Trouble } from './parts'
import { useAutopilot } from './PauseFooter'
import { RunSheet } from './RunSheet'
import './activity.css'

const VIEWS = ['now', 'history'] as const
type View = (typeof VIEWS)[number]
const VIEW_NAME: Record<View, string> = { now: 'Now', history: 'History' }

interface ActivityAnswer {
  runs: RunRow[]
  today: { cost: number; byItself: number }
  ci: CiToday | null
}

export const ActivityPage = ({ view: asked }: { view: string }) => {
  const view = VIEWS.find((name) => name === asked) ?? 'now'
  const { data, error, reload } = useResource<ActivityAnswer>('/activity', 5000)
  const autopilot = useAutopilot()
  const open = new URLSearchParams(window.location.search).get('run')
  const runs = data?.runs ?? []
  const { today } = autopilot.data ?? {}
  const ci = ciStat(data?.ci ?? null)
  return (
    <div className="sf-page">
      <Title title="Activity" sub={autopilot.text} />
      <div className="act-views">
        <Segmented<View> label="What to show" value={view} choices={VIEWS.map((name) => ({ value: name, label: VIEW_NAME[name] }))} onChange={(name) => openPage(placeLink('activity', { view: name }))} />
      </div>
      <Trouble error={error} />
      {view === 'now' && <NowView runs={data?.runs ?? (error ? [] : null)} reload={reload} />}
      {view === 'now' && data && (
        <>
          <Label>Today</Label>
          <Stats
            items={[
              { label: 'Autopilot runs today', value: String(today?.runs ?? data.today.byItself) },
              { label: 'Cost today', value: moneyText(today?.cost ?? data.today.cost) },
              ...(ci ? [ci] : []),
            ]}
          />
        </>
      )}
      {view === 'history' && <HistoryView runs={runs} reload={reload} />}
      {open && <RunSheet key={open} id={open} onChange={reload} />}
    </div>
  )
}
