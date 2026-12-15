import { useState } from 'react'
import { AskNextTime, undoEvent } from '../AskNextTime'
import { useResource } from '../shell/api'
import { type EventRow, policyOfEvent, type PolicyRow } from '../events'
import { Btn, Empty, Group, Label, LinkBtn, Loading, Row, Segmented } from '../ui/kit'
import { filterLog, logLine } from './activityView'
import { PlaceLine } from '../ui/ProjectPath'
import { usePlaces } from '../usePlaces'
import { placeOfEvent } from './runNames'
import { searchWith, tried, Trouble, useNow } from './parts'
import { historyItemOf } from '../shell/routes'
import { ItemHistory } from './ItemHistory'

const SHOWN = 200

export const LogView = () => {
  const history = historyItemOf(window.location.search)
  return history ? <ItemHistory key={history} id={history} /> : <WholeLog />
}

const WholeLog = () => {
  const now = useNow(30_000)
  const places = usePlaces()
  const { data, error, reload } = useResource<{ events: EventRow[] }>('/events?limit=1000', 10_000)
  const params = new URLSearchParams(window.location.search)
  const [words, setWords] = useState(params.get('of') ?? '')
  const [all, setAll] = useState(params.get('all') === '1')
  const keep = (changes: Record<string, string | null>) => window.history.replaceState(window.history.state, '', searchWith(changes))
  const found = filterLog(data?.events ?? [], words, !all)
  return (
    <>
      <div className="act-filter">
        <Label>Log · every automatic write and where it wrote</Label>
        <div className="sf-right">
          <input
            type="search"
            value={words}
            placeholder="Ticket, #PR or words"
            aria-label="Filter the log"
            onChange={(event) => {
              setWords(event.target.value)
              keep({ of: event.target.value.trim() })
            }}
          />
          <Segmented
            label="What to show"
            value={all ? 'all' : 'writes'}
            choices={[
              { value: 'writes', label: 'Writes' },
              { value: 'all', label: 'Everything' },
            ]}
            onChange={(value) => {
              setAll(value === 'all')
              keep({ all: value === 'all' ? '1' : null })
            }}
          />
        </div>
      </div>
      <Trouble error={error} />
      {!data && !error && <Loading />}
      {data && found.length === 0 && (
        <Empty title={words ? `Nothing about "${words}"` : 'Nothing was written yet'}>Every write to Linear, GitHub and Slack that goes through the app shows here, with Undo for ticket moves.</Empty>
      )}
      {found.length > 0 && (
        <Group lines label="Log">
          {found.slice(0, SHOWN).map((event) => {
            const line = logLine(event, now)
            return (
              <Row
                key={event.id}
                id={`event:${event.id}`}
                tone={line.tone}
                title={line.title}
                detail={<PlaceLine place={placeOfEvent(event, places)} title={line.title}>{line.detail}</PlaceLine>}
                actions={
                  <>
                    {line.url && (
                      <LinkBtn href={line.url} external look="ghost">
                        Open
                      </LinkBtn>
                    )}
                    {line.undo && <Btn busyText="Undoing…" onClick={() => tried(() => undoEvent(event.id, policyOfEvent(event))).then(reload)}>Undo{event.type === 'ticket.moved' ? ' move' : ''}</Btn>}
                    {event.undoneAt && policyOfEvent(event) && <AskNextTime policy={policyOfEvent(event) as PolicyRow} />}
                  </>
                }
              />
            )
          })}
        </Group>
      )}
      {found.length > SHOWN && <div className="sf-muted">{found.length - SHOWN} older ones. Filter to find them.</div>}
    </>
  )
}
