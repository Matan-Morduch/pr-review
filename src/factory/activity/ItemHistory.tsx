import { undoEvent } from '../AskNextTime'
import type { TimelineRow } from '../itemTimeline'
import type { ItemAction } from '../itemTypes'
import { openPage } from '../../lib/pageHistory'
import { Timeline } from '../item/Timeline'
import { useResource } from '../shell/api'
import { itemLink, placeLink } from '../shell/routes'
import { Btn, Label, Loading } from '../ui/kit'
import { openRun, runOfHref } from './openRun'
import { tried, Trouble } from './parts'

export const ItemHistory = ({ id }: { id: string }) => {
  const { data, error, reload } = useResource<{ item: { title: string; ticket: string | null }; timeline: TimelineRow[] }>(`/item?id=${encodeURIComponent(id)}`, 10_000)
  const act = (action: ItemAction): unknown => {
    const job = action.data?.job
    if ((action.do === 'watch' || action.do === 'report') && job) return openRun(`job:${job}`)
    const run = runOfHref(action.href ?? '')
    if (run) return openRun(run)
    if (action.do === 'open' && action.href) return action.href.startsWith('http') ? window.open(action.href, '_blank', 'noreferrer') : openPage(action.href)
    return openPage(itemLink(id))
  }
  return (
    <>
      <div className="act-filter">
        <Label>
          History of <a href={itemLink(id)}>{data ? [data.item.ticket, data.item.title].filter(Boolean).join(' ') : id}</a>
          {data ? ` · ${data.timeline.length}` : ''}
        </Label>
        <div className="sf-right">
          <Btn look="ghost" onClick={() => openPage(placeLink('activity', { view: 'history' }))}>
            The whole log
          </Btn>
        </div>
      </div>
      <Trouble error={error} />
      {!data && !error && <Loading />}
      {data && <Timeline everything rows={data.timeline} act={act} read={(job) => openRun(`job:${job}`)} undo={(row) => tried(() => undoEvent(row.undo ?? '', row.policy)).then(reload)} />}
    </>
  )
}
