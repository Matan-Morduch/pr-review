import { useState } from 'react'
import type { Doing } from '../autopilotWork'
import { sendTextOf } from '../sendText'
import { TICKET_ID } from '../../hub/hub'
import { call, useResource } from '../shell/api'
import { Btn, Group, Label, Row, Sheet } from '../ui/kit'
import { clockText, lastedFor } from './activityView'
import { PlaceLine } from '../ui/ProjectPath'
import { usePlaces } from '../usePlaces'
import { searchWith, tried, Trouble, useNow } from './parts'

interface SendEntry {
  id: string
  project: string
  subject: string
  title: string
  why: string
  message: boolean
  queuedAt: string
  state: string
  sendAt: string
  doing: Doing
}

const ReadSheet = ({ item, when, onClose, cancel }: { item: SendEntry; when: string; onClose: () => void; cancel: () => unknown }) => {
  const { where, text, note } = sendTextOf(item.doing)
  return (
    <Sheet
      title={item.title}
      onClose={onClose}
      actions={
        <>
          <Btn onClick={cancel}>Cancel it</Btn>
          <Btn look="primary" onClick={onClose}>
            Let it go out
          </Btn>
        </>
      }
    >
      <p className="sf-muted">
        {where} · {when}
      </p>
      <div className="sf-card act-message">{text || 'There is no text in it.'}</div>
      {note && <p className="sf-muted">{note}</p>}
    </Sheet>
  )
}

// A section of Now, there only while something waits to go out.
export const SendView = () => {
  const { data, error, reload } = useResource<{ items: SendEntry[] }>('/send-queue', 30_000)
  const items = data?.items ?? []
  const now = useNow(5000)
  const places = usePlaces()
  const waiting = items.filter((item) => item.state === 'waiting')
  const [read, setRead] = useState(() => new URLSearchParams(window.location.search).get('read'))
  const reading = waiting.find((item) => item.id === read)
  const keep = (id: string | null) => {
    setRead(id)
    window.history.replaceState(window.history.state, '', searchWith({ read: id }))
  }
  const cancel = (id: string) => tried(() => call('/send-queue/cancel', { id }), 'Cancelled. Nothing was sent.').then((done) => (reload(), done))
  const when = (item: SendEntry) => {
    const left = Date.parse(item.sendAt) - now
    return left <= 0 ? 'goes out within a minute' : left < 60 * 60_000 ? `goes out in ${lastedFor(left)}` : `goes out ${clockText(item.sendAt, now)}${item.message ? ', when messages may go out' : ''}`
  }
  return (
    <>
      <Trouble error={error} />
      {waiting.length > 0 && (
        <>
          <Label>Waiting to send · {waiting.length} · you can still stop these</Label>
          <Group lines label="Waiting to send">
            {waiting.map((item) => (
              <Row
                key={item.id}
                id={`send:${item.id}`}
                tone="you"
                title={item.title}
                detail={<PlaceLine place={places.of(TICKET_ID.test(item.subject) ? item.subject : item.project, item.project)} title={item.title}>{`written ${clockText(item.queuedAt, now)} by Autopilot · ${when(item)}`}</PlaceLine>}
                why={item.why}
                actions={
                  <>
                    <Btn onClick={() => keep(item.id)}>Read</Btn>
                    <Btn onClick={() => cancel(item.id)}>Cancel</Btn>
                  </>
                }
              />
            ))}
          </Group>
        </>
      )}
      {reading && <ReadSheet item={reading} when={when(reading)} onClose={() => keep(null)} cancel={() => cancel(reading.id).then((done) => done && keep(null))} />}
    </>
  )
}
