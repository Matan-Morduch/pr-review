import { useState } from 'react'
import type { ChildItem, ItemTone } from '../itemTypes'
import { itemLink } from '../shell/routes'
import { NamedTicket } from '../ui/ProjectPath'
import { Btn, Group, Label, Pill, Row } from '../ui/kit'

const ORDER: ItemTone[] = ['stopped', 'you', 'moving', 'waiting', 'done']

// The bugs and requests of a feature: open ones first, the closed ones folded.
export const Children = ({ items }: { items: readonly ChildItem[] }) => {
  const [closedOpen, setClosedOpen] = useState(false)
  // A bug of the dev test without a ticket is already in the report.
  const own = items.filter((child) => !child.id.startsWith('bug:dt:'))
  if (own.length === 0) return null
  const open = own.filter((child) => child.stage !== 'done').sort((left, right) => ORDER.indexOf(left.tone) - ORDER.indexOf(right.tone))
  const closed = own.filter((child) => child.stage === 'done')
  const row = (child: ChildItem) => <Row key={child.id} tone={child.tone} title={child.ticket ? <NamedTicket id={child.ticket} name={child.title} /> : child.title} href={itemLink(child.id)} pill={<Pill>{child.kind === 'bug' ? 'Bug' : 'Request'}</Pill>} detail={child.next} />
  return (
    <>
      <Label>Bugs and requests · {open.length === 0 ? 'none open' : `${open.length} open`}</Label>
      <Group lines label="Bugs and requests">
        {open.map(row)}
        {closed.length > 0 && (
          <Row
            tone="done"
            title={`${closed.length} closed`}
            actions={
              <Btn look="ghost" aria-expanded={closedOpen} aria-label={`${closedOpen ? 'Hide' : 'Show'} the closed bugs and requests`} onClick={() => setClosedOpen(!closedOpen)}>
                {closedOpen ? 'Hide' : 'Show'}
              </Btn>
            }
          />
        )}
        {closedOpen && closed.map(row)}
      </Group>
    </>
  )
}
