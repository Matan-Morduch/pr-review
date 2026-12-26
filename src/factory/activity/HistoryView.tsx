import { useState } from 'react'
import { useResource } from '../shell/api'
import { historyItemOf } from '../shell/routes'
import { Btn, Label, Stats } from '../ui/kit'
import { groupRuns, type RunRow, type WeekAnswer, weekStats } from './activityView'
import { ItemHistory } from './ItemHistory'
import { LogView } from './LogView'
import { RunLines } from './NowView'
import { Trouble } from './parts'
import { WeekView } from './WeekView'

const Week = () => {
  const { data, error } = useResource<WeekAnswer>('/events/measures', 60_000)
  const [all, setAll] = useState(false)
  return (
    <>
      <div className="act-filter">
        <Label>This week</Label>
        <div className="sf-right">
          <Btn look="ghost" aria-expanded={all} disabled={!data} onClick={() => setAll(!all)}>
            {all ? 'Hide the other numbers' : 'All numbers'}
          </Btn>
        </div>
      </div>
      <Trouble error={error} />
      {data && <Stats items={weekStats(data)} />}
      {all && data && <WeekView data={data} />}
    </>
  )
}

export const HistoryView = ({ runs, reload }: { runs: RunRow[]; reload: () => unknown }) => {
  const { finished } = groupRuns(runs)
  const item = historyItemOf(window.location.search)
  if (item) return <ItemHistory key={item} id={item} />
  return (
    <>
      <Week />
      {finished.length > 0 && (
        <>
          <Label>Ended in the last day · {finished.length}</Label>
          <RunLines runs={finished} label="Ended in the last day" reload={reload} />
        </>
      )}
      <LogView />
    </>
  )
}
