import { useDesk } from '../../hub/useDesk'
import type { WorkItemView } from '../itemTypes'
import { NOWHERE, type Place } from '../projectOf'
import { itemLink } from '../shell/routes'
import { Pill, Row } from '../ui/kit'
import { NamedTicket, PlaceLine } from '../ui/ProjectPath'
import { alertLine, areaWord, stageLine } from './workList'

const KIND = { feature: 'Feature', bug: 'Bug', task: 'Task', idea: 'Idea' } as const

// The name of a feature is its project; a bug, a request and a feature inside a bigger one say what they are under.
const saidPlace = (item: WorkItemView, place: Place): Place => (item.kind === 'feature' && !place.sub ? NOWHERE : place)

// `others`: how much more open work of the same project this line speaks for.
export const ItemRow = ({ item, place = NOWHERE, others = 0, href = itemLink(item.id) }: { item: WorkItemView; place?: Place; others?: number; href?: string }) => {
  const desk = useDesk()
  const area = areaWord(item, desk.items ?? [], desk.areas)
  const under = saidPlace(item, place)
  return (
    <Row
      id={item.id}
      tone={item.next.tone}
      title={under.project || !item.ticket ? item.title : <NamedTicket id={item.ticket} name={item.title === item.ticket ? '' : item.title} />}
      href={href}
      pill={area && <Pill tone="stopped">{area}</Pill>}
      detail={
        <>
          {KIND[item.kind]} ·{' '}
          <PlaceLine place={under} title={item.title}>
            {[alertLine(item, Date.now()), item.next.text, item.next.sub, stageLine(item), others > 0 && `${others} more in this project`].filter(Boolean).join(' · ')}
            {item.error && <span className="sf-work-error"> · {item.error}</span>}
          </PlaceLine>
        </>
      }
    />
  )
}
