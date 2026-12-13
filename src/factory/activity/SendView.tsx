import { call } from '../shell/api'
import { Btn, Empty, Group, Label, Row } from '../ui/kit'
import { clockText, lastedFor } from './activityView'
import { tried, useNow } from './parts'

export interface SendEntry {
  id: string
  project: string
  title: string
  why: string
  message: boolean
  queuedAt: string
  state: string
  sendAt: string
}

export const SendView = ({ items, reload }: { items: SendEntry[]; reload: () => unknown }) => {
  const now = useNow(5000)
  const waiting = items.filter((item) => item.state === 'waiting')
  const when = (item: SendEntry) => {
    const left = Date.parse(item.sendAt) - now
    return left <= 0 ? 'goes out within a minute' : left < 60 * 60_000 ? `goes out in ${lastedFor(left)}` : `goes out ${clockText(item.sendAt, now)}${item.message ? ', your work hours' : ''}`
  }
  return (
    <>
      <Label>Waiting to send · you can still stop these</Label>
      {waiting.length === 0 ? (
        <Empty title="Nothing waits to go out">Messages to people and new tickets that Autopilot writes by itself wait here for 10 minutes first.</Empty>
      ) : (
        <Group label="Waiting to send">
          {waiting.map((item) => (
            <Row
              key={item.id}
              id={`send:${item.id}`}
              tone="you"
              title={`${item.title} · ${item.project}`}
              detail={`written ${clockText(item.queuedAt, now)} by Autopilot · ${when(item)}`}
              why={item.why}
              actions={<Btn onClick={() => tried(() => call('/send-queue/cancel', { id: item.id }), 'Cancelled. Nothing was sent.').then(reload)}>Cancel</Btn>}
            />
          ))}
        </Group>
      )}
    </>
  )
}
