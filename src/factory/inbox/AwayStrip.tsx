import { useEffect, useState } from 'react'
import { timeAgo } from '../../lib/time'
import { undoEvent } from '../AskNextTime'
import { type EventRow, policyOfEvent } from '../events'
import { placeText } from '../projectOf'
import { useResource } from '../shell/api'
import { placeLink } from '../shell/routes'
import { Btn, Group, LinkBtn, Row, Sheet, Strip } from '../ui/kit'
import { usePlaces } from '../usePlaces'
import { awayNews, awayText, readVisit, visitNow } from './away'

const VISIT_KEY = 'pr-review.inbox-visit'

const useAway = () => {
  const [since, setSince] = useState(() => {
    const visit = visitNow(readVisit(window.localStorage.getItem(VISIT_KEY)), Date.now())
    window.localStorage.setItem(VISIT_KEY, JSON.stringify(visit))
    return visit.awaySince
  })
  useEffect(() => {
    const seen = () => {
      if (document.visibilityState !== 'visible') return
      const visit = visitNow(readVisit(window.localStorage.getItem(VISIT_KEY)), Date.now())
      window.localStorage.setItem(VISIT_KEY, JSON.stringify(visit))
      setSince(visit.awaySince)
    }
    const timer = window.setInterval(seen, 60_000)
    document.addEventListener('visibilitychange', seen)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', seen)
    }
  }, [])
  const close = () => {
    window.localStorage.setItem(VISIT_KEY, JSON.stringify({ seenAt: new Date().toISOString(), awaySince: null }))
    setSince(null)
  }
  return { since, close }
}

export const Away = () => {
  const { since, close } = useAway()
  const [all, setAll] = useState(false)
  const places = usePlaces()
  const { data, reload } = useResource<{ events: EventRow[] }>(since ? `/events?by=app&since=${encodeURIComponent(since)}&limit=300` : null, 60_000)
  const events = data?.events ?? []
  const text = awayText(events)
  const news = awayNews(events)
  if (!since || !text) return null
  return (
    <>
      <Strip
        title="While you were away"
        action={
          <>
            <Btn look="ghost" onClick={() => setAll(true)}>
              See all {news.length}
            </Btn>
            <Btn look="ghost" onClick={close}>
              Got it
            </Btn>
          </>
        }
      >
        {text}
      </Strip>
      {all && (
        <Sheet title="While you were away" wide onClose={() => setAll(false)} actions={<><LinkBtn href={placeLink('activity', { view: 'history' })}>Open the log</LinkBtn><Btn onClick={() => setAll(false)}>Done</Btn></>}>
          <Group>
            {news.map((event) => (
              <Row
                key={event.id}
                tone={/failed|stopped/.test(event.type) ? 'stopped' : 'done'}
                title={event.text}
                detail={[event.ticket && placeText(places.of(event.ticket)), event.where, timeAgo(event.at)].filter(Boolean).join(' · ')}
                actions={
                  event.undo && (
                    <Btn
                      look="ghost"
                      onClick={async () => {
                        await undoEvent(event.id, policyOfEvent(event))
                        await reload()
                      }}
                    >
                      Undo
                    </Btn>
                  )
                }
              />
            ))}
          </Group>
        </Sheet>
      )}
    </>
  )
}
