import { useState } from 'react'
import type { Wait } from '../../hub/waits'
import { waitNote } from '../../hub/waits'
import { featureId } from '../ids'
import { ReminderSheet } from '../item/Waits'
import { NOWHERE, type Place } from '../projectOf'
import { itemLink } from '../shell/routes'
import { Btn, LinkBtn, Row } from '../ui/kit'
import { NamedTicket, PlaceLine } from '../ui/ProjectPath'

// One answer you wait for. It stands with its project on Work, and you can ask again from here.
export const WaitRow = ({ wait, name, place, href = itemLink(featureId(wait.ticket)), run }: { wait: Wait; name: string; place: Place; href?: string; run: (work: () => Promise<unknown>) => Promise<void> }) => {
  const [remind, setRemind] = useState(false)
  return (
    <>
      <Row
        id={`wait:${wait.ticket}`}
        tone="waiting"
        title={<NamedTicket id={wait.ticket} name={name} />}
        href={href}
        detail={
          <PlaceLine place={place.sub ? place : NOWHERE} title={name}>
            {waitNote(wait, new Date())}
          </PlaceLine>
        }
        actions={
          <span className="sf-inbox-extra">
            {wait.thread && (
              <LinkBtn href={wait.thread} external look="ghost">
                Thread
              </LinkBtn>
            )}
            <Btn onClick={() => setRemind(true)}>Send a reminder…</Btn>
          </span>
        }
      />
      {remind && <ReminderSheet wait={wait} run={run} onClose={() => setRemind(false)} />}
    </>
  )
}
