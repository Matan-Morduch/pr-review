import { sayNamed } from '../projectOf'
import type { CostRow } from '../runCost'
import { useResource } from '../shell/api'
import { itemLink } from '../shell/routes'
import { Group, Label, Row } from '../ui/kit'
import { NamedTicket } from '../ui/ProjectPath'
import { usePlaces } from '../usePlaces'
import { moneyText } from './activityView'
import { projectCosts } from './costsByProject'

export const ProjectCosts = () => {
  const places = usePlaces()
  const { data } = useResource<{ rows: CostRow[] }>('/costs', 60_000)
  if (!data || !places.ready) return null
  const rows = projectCosts(data.rows, places)
  if (rows.length === 0) return null
  return (
    <>
      <Label>This week · cost per project</Label>
      <Group lines label="Cost per project">
        {rows.map(({ project, runs, cost, lastWeek }) => (
          <Row
            key={project?.id ?? 'none'}
            tone="waiting"
            title={project ? <NamedTicket {...project} /> : 'No project'}
            full={project ? sayNamed(project) : undefined}
            href={project ? itemLink(`feature:${project.id}`) : undefined}
            detail={`Claude worked ${runs} time${runs === 1 ? '' : 's'} ·  last week: ${moneyText(lastWeek)}`}
            actions={<span className="act-value">{moneyText(cost)}</span>}
          />
        ))}
      </Group>
    </>
  )
}
